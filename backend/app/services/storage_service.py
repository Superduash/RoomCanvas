import os
import uuid
import io
import asyncio
import httpx
import logging
import time
import random
import json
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

def _reset_supabase_client():
    """Reset the global client after a transport error to rebuild stale connections."""
    global _supabase_client
    _supabase_client = None

def _is_retryable_error(exc: Exception) -> bool:
    """Check if an exception should trigger a retry."""
    exc_str = str(exc).lower()
    
    # JSONDecodeError from HTML error pages (Cloudflare 520, etc.)
    if isinstance(exc, json.JSONDecodeError):
        return True
    
    # HTTP transport/timeout errors
    if isinstance(exc, (httpx.TimeoutException, httpx.TransportError, httpx.NetworkError)):
        return True
    
    # Check for 5xx status codes in exception text
    retryable_codes = ['500', '502', '503', '504', '520', '521', '522', '523', '524', '525', '526']
    if any(code in exc_str for code in retryable_codes):
        return True
    
    # Check if it's a storage3 error with status code
    if hasattr(exc, 'response') and hasattr(exc.response, 'status_code'):
        status = exc.response.status_code
        if 500 <= status < 600:
            return True
    
    return False

def _clean_error_message(exc: Exception) -> str:
    """Extract clean error message, stripping HTML."""
    msg = str(exc)
    # If it looks like HTML (contains tags), strip to just the status
    if '<html' in msg.lower() or '<!doctype' in msg.lower():
        # Try to extract just the status code
        for code in ['520', '502', '503', '504', '500']:
            if code in msg:
                return f"Storage returned {code} error"
        return "Storage returned an error (HTML response)"
    return msg[:200]  # Limit message length

def _retry_with_backoff(max_attempts: int = 4):
    """Decorator for retrying storage operations with exponential backoff."""
    def decorator(func):
        async def wrapper(*args, **kwargs):
            last_exception = None
            
            for attempt in range(max_attempts):
                try:
                    return await func(*args, **kwargs)
                except Exception as exc:
                    last_exception = exc
                    
                    # Don't retry 4xx errors (auth, permissions, size limits)
                    if hasattr(exc, 'response') and hasattr(exc.response, 'status_code'):
                        status = exc.response.status_code
                        if 400 <= status < 500:
                            logger.error(f"Storage error {status} (not retrying): {_clean_error_message(exc)}")
                            raise
                    
                    # Check if retryable
                    if not _is_retryable_error(exc):
                        logger.error(f"Non-retryable storage error: {_clean_error_message(exc)}")
                        raise
                    
                    # Log retry
                    if attempt < max_attempts - 1:
                        backoff = min(0.5 * (2 ** attempt), 4.0)  # 0.5s, 1s, 2s, 4s cap
                        jitter = random.uniform(0, 0.1 * backoff)
                        wait = backoff + jitter
                        logger.warning(
                            f"Storage operation failed (attempt {attempt + 1}/{max_attempts}), "
                            f"retrying in {wait:.2f}s: {_clean_error_message(exc)}"
                        )
                        await asyncio.sleep(wait)
                        
                        # Reset client after transport errors
                        if isinstance(exc, (httpx.TransportError, httpx.NetworkError)):
                            _reset_supabase_client()
                    else:
                        logger.error(
                            f"Storage operation failed after {max_attempts} attempts: "
                            f"{_clean_error_message(exc)}"
                        )
            
            # All retries exhausted
            clean_msg = _clean_error_message(last_exception)
            raise InferenceServiceError(
                f"Storage is temporarily unavailable: {clean_msg}",
                503
            )
        
        return wrapper
    return decorator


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
    @_retry_with_backoff(max_attempts=4)
    async def _upload_bytes_safe(key: str, data: bytes, content_type: str) -> str:
        """Upload with retry logic. Always run via this wrapper from async code."""
        await asyncio.to_thread(StorageService._upload_bytes, key, data, content_type)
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

            # Upload all three with retry protection
            await asyncio.gather(
                StorageService._upload_bytes_safe(key, cleaned_bytes, "image/jpeg"),
                StorageService._upload_bytes_safe(f"{stem}_thumb.webp", thumb_bytes, "image/webp"),
                StorageService._upload_bytes_safe(f"{stem}_med.webp", med_bytes, "image/webp"),
            )
            logger.info(f"Uploaded cleaned image + derivatives to Supabase Storage: {key}")
        except InferenceServiceError:
            # Already a clean error message
            raise
        except Exception as e:
            logger.error(f"Error uploading file to Supabase: {e}")
            raise InferenceServiceError(f"Could not save upload file: {_clean_error_message(e)}", 503)

        return key

    @staticmethod
    async def save_upload_bytes(cleaned_bytes: bytes, content_type: str, filename: str, prefix: str = "uploads") -> str:
        """Save already-cleaned image bytes to storage. Used when cleaning is done upstream."""
        stem = f"{prefix}/{uuid.uuid4().hex}"
        key = f"{stem}.jpg"

        try:
            from app.utils.image_utils import make_derivatives

            thumb_bytes, med_bytes = make_derivatives(cleaned_bytes)

            # Upload all three with retry protection
            await asyncio.gather(
                StorageService._upload_bytes_safe(key, cleaned_bytes, "image/jpeg"),
                StorageService._upload_bytes_safe(f"{stem}_thumb.webp", thumb_bytes, "image/webp"),
                StorageService._upload_bytes_safe(f"{stem}_med.webp", med_bytes, "image/webp"),
            )
            logger.info(f"Uploaded cleaned image + derivatives to Supabase Storage: {key}")
        except InferenceServiceError:
            raise
        except Exception as e:
            logger.error(f"Error uploading bytes to Supabase: {e}")
            raise InferenceServiceError(f"Could not save upload: {_clean_error_message(e)}", 503)

        return key

    @staticmethod
    @_retry_with_backoff(max_attempts=3)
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
        """Normalize result bytes, create WebP thumb/medium, and upload all 3.
        Upload full image FIRST (required), then derivatives. If derivatives fail, complete with None."""
        from app.utils.image_utils import normalize_result_image, make_derivatives

        stem = f"{prefix}/{uuid.uuid4().hex}_gen"
        full_key = f"{stem}.jpg"
        thumb_key = f"{stem}_thumb.webp"
        med_key = f"{stem}_med.webp"

        full_bytes, width, height = normalize_result_image(raw_bytes, target_width, target_height)
        thumb_bytes, med_bytes = make_derivatives(full_bytes)

        # Upload full image FIRST (this is required - will raise on failure)
        await StorageService._upload_bytes_safe(full_key, full_bytes, "image/jpeg")
        logger.info(f"Uploaded full result image: {full_key} ({width}x{height})")

        # Upload derivatives - if these fail, still complete the generation
        thumb_path = thumb_key
        med_path = med_key
        
        try:
            await asyncio.gather(
                StorageService._upload_bytes_safe(thumb_key, thumb_bytes, "image/webp"),
                StorageService._upload_bytes_safe(med_key, med_bytes, "image/webp"),
            )
            logger.info(f"Uploaded derivatives: {thumb_key}, {med_key}")
        except Exception as e:
            logger.warning(
                f"Failed to upload derivatives for {full_key} after retries: {_clean_error_message(e)}. "
                f"Completing generation with full image only."
            )
            thumb_path = None
            med_path = None

        return {
            "image_path": full_key,
            "thumb_path": thumb_path,
            "medium_path": med_path,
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
    @_retry_with_backoff(max_attempts=3)
    async def download_image_as_pil(key: str) -> "Image.Image":
        if not key:
            raise ValueError("Image key is empty")
        
        # If the key is already a full URL (e.g. legacy http path), use it, otherwise resolve it
        url = key if key.startswith("http") else StorageService.resolve_public_url(key)
        
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            content = resp.content
            
        from PIL import Image
        return Image.open(io.BytesIO(content))

    @staticmethod
    def resolve_public_url(key: str | None) -> str:
        if not key:
            return ""
        cleaned = key.strip()
        if cleaned.startswith("file://") or cleaned.startswith("/tmp/") or (len(cleaned) >= 3 and cleaned[1] == ":" and cleaned[2] in ("\\", "/")):
            return ""
        if cleaned.startswith("http"):
            return cleaned
        return _get_supabase().storage.from_(_BUCKET).get_public_url(cleaned)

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


