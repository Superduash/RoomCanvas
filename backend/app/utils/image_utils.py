import hashlib
import io
import logging
from PIL import Image, ImageOps
from fastapi import UploadFile
from app.config import settings
from app.utils.exceptions import InvalidImageError

logger = logging.getLogger(__name__)

# Decompression bomb guard (~40 MP)
Image.MAX_IMAGE_PIXELS = 40_000_000


def _to_rgb_upright(image: Image.Image) -> Image.Image:
    """Apply EXIF orientation first, take first frame if animated, and convert to RGB."""
    try:
        if getattr(image, "is_animated", False):
            image.seek(0)
    except Exception:
        pass

    image = ImageOps.exif_transpose(image)

    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        bg = Image.new("RGB", image.size, (255, 255, 255))
        rgba = image.convert("RGBA")
        bg.paste(rgba, mask=rgba.split()[3])
        return bg
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def validate_image_file(upload_file: UploadFile) -> None:
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if upload_file.content_type not in allowed_types:
        logger.warning(f"File validation failed. Unsupported content-type: {upload_file.content_type}")
        raise InvalidImageError(
            f"Unsupported file format: {upload_file.content_type}. Only JPEG, PNG, and WEBP are allowed."
        )

    try:
        upload_file.file.seek(0, 2)
        size_bytes = upload_file.file.tell()
        upload_file.file.seek(0)
    except Exception as e:
        logger.error(f"Failed to read file size: {e}")
        raise InvalidImageError("Could not read uploaded image size.")

    max_size_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if size_bytes > max_size_bytes:
        logger.warning(f"File size validation failed: {size_bytes} bytes exceeds {max_size_bytes} bytes limit.")
        raise InvalidImageError(
            f"Image size exceeds the limit of {settings.MAX_UPLOAD_SIZE_MB}MB."
        )

    try:
        upload_file.file.seek(0)
        img_bytes = upload_file.file.read()
        img = Image.open(io.BytesIO(img_bytes))
        img.verify()
        upload_file.file.seek(0)
    except Exception as e:
        logger.error(f"Image content verification failed: {e}")
        raise InvalidImageError("The uploaded file is not a valid image.")


def clean_upload_image(raw_bytes: bytes, max_dimension: int = 1536) -> tuple[bytes, int, int, str]:
    """
    Open raw upload bytes, apply EXIF orientation, convert to RGB,
    resize to max_dimension on long side, and encode progressive JPEG q90.
    Returns (jpeg_bytes, width, height, sha256_hex).
    """
    try:
        img = Image.open(io.BytesIO(raw_bytes))
    except Exception as e:
        raise InvalidImageError(f"Could not decode image: {e}")

    img = _to_rgb_upright(img)
    w, h = img.size
    if max(w, h) > max_dimension:
        scale = max_dimension / max(w, h)
        w, h = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
        img = img.resize((w, h), Image.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="JPEG", quality=90, progressive=True, optimize=True)
    cleaned = out.getvalue()
    sha256_hex = hashlib.sha256(cleaned).hexdigest()
    return cleaned, w, h, sha256_hex


def resize_for_upload(image: Image.Image, max_dimension: int = 1536) -> bytes:
    """Resize a PIL image upright to RGB JPEG q90."""
    image = _to_rgb_upright(image)
    w, h = image.size
    if max(w, h) > max_dimension:
        scale = max_dimension / max(w, h)
        new_w, new_h = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
        image = image.resize((new_w, new_h), Image.LANCZOS)

    out = io.BytesIO()
    image.save(out, format="JPEG", quality=90, progressive=True, optimize=True)
    return out.getvalue()


def normalize_result_image(
    raw_bytes: bytes,
    target_width: int | None = None,
    target_height: int | None = None,
) -> tuple[bytes, int, int]:
    """
    Normalize a generated result image: upright EXIF, RGB, center-crop to target aspect
    ratio if it differs by >1%, and resize to target dimensions (never upscaling above target).
    Returns (jpeg_bytes, width, height).
    """
    try:
        img = Image.open(io.BytesIO(raw_bytes))
    except Exception as e:
        raise InvalidImageError(f"Could not decode generated image: {e}")

    img = _to_rgb_upright(img)
    w, h = img.size

    if target_width and target_height and target_width > 0 and target_height > 0:
        target_ratio = target_width / target_height
        curr_ratio = w / h if h > 0 else target_ratio
        if abs(curr_ratio - target_ratio) / target_ratio > 0.01:
            if curr_ratio > target_ratio:
                # Image is wider than target -> crop width
                new_w = max(1, int(round(h * target_ratio)))
                left = (w - new_w) // 2
                img = img.crop((left, 0, left + new_w, h))
            else:
                # Image is taller than target -> crop height
                new_h = max(1, int(round(w / target_ratio)))
                top = (h - new_h) // 2
                img = img.crop((0, top, w, top + new_h))
            w, h = img.size

        if w != target_width or h != target_height:
            img = img.resize((target_width, target_height), Image.LANCZOS)
            w, h = target_width, target_height

    out = io.BytesIO()
    img.save(out, format="JPEG", quality=90, progressive=True, optimize=True)
    return out.getvalue(), w, h


def make_derivatives(image_bytes: bytes) -> tuple[bytes, bytes]:
    """
    Generate thumb (480px wide WebP q75) and medium (960px wide WebP q80) derivatives.
    Returns (thumb_bytes, medium_bytes).
    """
    img = _to_rgb_upright(Image.open(io.BytesIO(image_bytes)))
    w, h = img.size

    def _encode_webp(max_w: int, quality: int) -> bytes:
        if w > max_w:
            scale = max_w / w
            resized = img.resize((max_w, max(1, int(round(h * scale)))), Image.LANCZOS)
        else:
            resized = img
        buf = io.BytesIO()
        resized.save(buf, format="WEBP", quality=quality, method=4)
        return buf.getvalue()

    return _encode_webp(480, 75), _encode_webp(960, 80)
