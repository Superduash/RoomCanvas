import os
import uuid
import io
import asyncio
import httpx
import logging
from pathlib import Path
from fastapi import UploadFile
from supabase import create_client, Client
from app.config import settings
from app.repositories.generation_repository import GenerationRepository
from app.utils.exceptions import InferenceServiceError

logger = logging.getLogger(__name__)

_supabase_client: Client | None = None
_BUCKET = settings.SUPABASE_BUCKET

def is_storage_configured() -> bool:
    return bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_ROLE_KEY)

def _get_supabase() -> Client:
    """Lazy-initialize the Supabase client on first use."""
    global _supabase_client
    if _supabase_client is not None:
        return _supabase_client
    if not is_storage_configured():
        raise InferenceServiceError("Storage is not configured", 503)
    _supabase_client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    return _supabase_client


class StorageService:
    @staticmethod
    def _ext_for(filename: str | None, content_type: str | None) -> str:
        ext = Path(filename or "").suffix.lower()
        if ext in {".jpg", ".jpeg", ".png", ".webp"}:
            return ext
        content_type_map = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
        return content_type_map.get(content_type, ".jpg")

    @staticmethod
    def _upload_bytes(key: str, data: bytes, content_type: str) -> str:
        """Sync call — always run via asyncio.to_thread from async code, never awaited directly."""
        _get_supabase().storage.from_(_BUCKET).upload(
            path=key,
            file=data,
            file_options={
                "content-type": content_type,
                "cache-control": "public, max-age=31536000, immutable",
                "upsert": "true",
            },
        )
        return key

    @staticmethod
    async def save_upload(upload_file: UploadFile, prefix: str = "uploads") -> str:
        stem = f"{prefix}/{uuid.uuid4().hex}"
        key = f"{stem}.jpg"

        try:
            from app.utils.image_utils import clean_upload_image, make_derivatives

            await upload_file.seek(0)
            img_bytes = await upload_file.read()
            cleaned_bytes, _w, _h, _hash = clean_upload_image(img_bytes, max_dimension=1536)
            thumb_bytes, med_bytes = make_derivatives(cleaned_bytes)

            await asyncio.gather(
                asyncio.to_thread(StorageService._upload_bytes, key, cleaned_bytes, "image/jpeg"),
                asyncio.to_thread(StorageService._upload_bytes, f"{stem}_thumb.webp", thumb_bytes, "image/webp"),
                asyncio.to_thread(StorageService._upload_bytes, f"{stem}_med.webp", med_bytes, "image/webp"),
            )
            logger.info(f"Uploaded cleaned image + derivatives to Supabase Storage: {key}")
        except Exception as e:
            logger.error(f"Error uploading file to Supabase: {e}")
            raise RuntimeError(f"Could not save upload file: {e}")

        return key

    @staticmethod
    async def download_bytes(image_url: str) -> bytes:
        """Fetch image bytes from an HTTP(S) URL or decode a data: URL."""
        url_str = str(image_url)
        if url_str.startswith("data:"):
            import base64
            _, encoded = url_str.split(",", 1)
            return base64.b64decode(encoded)

        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(url_str)
            resp.raise_for_status()
            return resp.content

    @staticmethod
    async def save_result_with_derivatives(
        raw_bytes: bytes,
        prefix: str = "generated",
        target_width: int | None = None,
        target_height: int | None = None,
    ) -> dict:
        """Normalize result bytes, create WebP thumb/medium, and upload all 3."""
        from app.utils.image_utils import normalize_result_image, make_derivatives

        stem = f"{prefix}/{uuid.uuid4().hex}_gen"
        full_key = f"{stem}.jpg"
        thumb_key = f"{stem}_thumb.webp"
        med_key = f"{stem}_med.webp"

        full_bytes, width, height = normalize_result_image(raw_bytes, target_width, target_height)
        thumb_bytes, med_bytes = make_derivatives(full_bytes)

        await asyncio.gather(
            asyncio.to_thread(StorageService._upload_bytes, full_key, full_bytes, "image/jpeg"),
            asyncio.to_thread(StorageService._upload_bytes, thumb_key, thumb_bytes, "image/webp"),
            asyncio.to_thread(StorageService._upload_bytes, med_key, med_bytes, "image/webp"),
        )
        logger.info(f"Uploaded normalized result + derivatives: {full_key} ({width}x{height})")
        return {
            "image_path": full_key,
            "thumb_path": thumb_key,
            "medium_path": med_key,
            "width": width,
            "height": height,
        }

    @staticmethod
    async def download_and_save(image_url: str, prefix: str = "generated") -> str:
        try:
            content = await StorageService.download_bytes(image_url)
            saved = await StorageService.save_result_with_derivatives(content, prefix=prefix)
            return saved["image_path"]
        except Exception as e:
            logger.error(f"Failed to download/upload image from {image_url}: {e}")
            raise RuntimeError(f"Could not save generated image: {e}")

    @staticmethod
    async def download_image_as_pil(key: str) -> "Image.Image":
        if not key:
            raise ValueError("Image key is empty")
        
        # If the key is already a full URL (e.g. legacy http path), use it, otherwise resolve it
        url = key if key.startswith("http") else StorageService.resolve_public_url(key)
        
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                content = resp.content
                
            from PIL import Image
            return Image.open(io.BytesIO(content))
        except Exception as e:
            logger.error(f"Failed to download image from Supabase at {url}: {e}")
            raise RuntimeError(f"Could not load image from Supabase: {e}")

    @staticmethod
    def resolve_public_url(key: str | None) -> str:
        if not key:
            return ""
        if key.startswith("http"):
            return key
        return _get_supabase().storage.from_(_BUCKET).get_public_url(key)

    @staticmethod
    def delete_file_if_exists(file_path: str):
        if not file_path:
            return
        try:
            _get_supabase().storage.from_(_BUCKET).remove([file_path])
            logger.info(f"Deleted file from Supabase Storage: {file_path}")
        except Exception as e:
            logger.warning(f"Could not delete file {file_path} from Supabase: {e}")

    @staticmethod
    def delete_by_url_if_exists(url: str):
        if not url:
            return
        bucket_segment = f"/{_BUCKET}/"
        if bucket_segment in url:
            key = url.split(bucket_segment, 1)[1]
            StorageService.delete_file_if_exists(key)


