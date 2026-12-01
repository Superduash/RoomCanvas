from fastapi import APIRouter, Depends, UploadFile, File, Form
from fastapi.concurrency import run_in_threadpool
from app.database.session import get_db
from sqlalchemy.ext.asyncio import AsyncSession
from app.repositories.generation_repository import GenerationRepository
from app.services.analysis_service import AnalysisService
from app.services.storage_service import StorageService
from app.utils.image_utils import validate_image_file, clean_upload_image, read_image_header
from app.schemas.generation import AnalyzeResponse
from app.middleware.rate_limit import RateLimiter
from app.auth.dependencies import get_current_user
from app.database.models import User
import asyncio
import logging
try:
    import resource
except ImportError:
    resource = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/analyze", tags=["Analysis"])

# Semaphore to limit concurrent image processing (512 MB instance can't handle 2 big images at once)
_image_processing_semaphore = asyncio.Semaphore(1)

@router.post(
    "",
    response_model=AnalyzeResponse,
    status_code=201,
    dependencies=[Depends(RateLimiter("analyze", 60, 3600))],

    responses={
        201: {
            "description": "Room analyzed successfully (or gracefully handled fallback in case of AI provider failure).",
            "content": {
                "application/json": {
                    "example": {
                        "analysis_id": 1,
                        "room_type": "Living Room",
                        "furniture": [
                            {"item": "Sofa", "description": "3-seater beige fabric sofa", "estimated_price_range": "$500-$800"}
                        ],
                        "estimated_dimensions": {"width_ft": 12.5, "length_ft": 15.0, "confidence": "high"},
                        "layout_notes": "Good flow, keep main pathway clear.",
                        "color_palette": [
                            {"name": "Off White", "hex": "#F5F5F0"}
                        ],
                        "lighting_suggestions": "Add warm floor lamps to corners.",
                        "estimated_budget_range": "$1500-$2500",
                        "style_explanation": "Scandinavian design maximizes natural light and space efficiency.",
                        "redesign_prompt": "Scandinavian living room with beige sofa, ash wood coffee table, and soft green wall accents."
                    }
                }
            }
        },
        400: {
            "description": "Invalid image payload or dimensions exceed limitations.",
            "content": {
                "application/json": {
                    "example": {"detail": "Unsupported file format: text/plain. Only JPEG, PNG, and WEBP are allowed."}
                }
            }
        }
    }
)

async def analyze_room(
    image: UploadFile = File(...),
    style: str = Form(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Upload a room image and generate detailed interior design analysis recommendations.
    
    Memory-efficient: reads upload once, downscales immediately, uses cleaned bytes for both storage and analysis.
    """
    validate_image_file(image)
    
    # Read upload bytes exactly once
    image.file.seek(0)
    raw_bytes = image.file.read()
    
    # Check dimensions before heavy processing
    orig_w, orig_h, fmt = await run_in_threadpool(read_image_header, raw_bytes)
    orig_mb = len(raw_bytes) / (1024 * 1024)
    
    # Clean image with semaphore to prevent concurrent OOM
    async with _image_processing_semaphore:
        cleaned_bytes, clean_w, clean_h, sha256 = await run_in_threadpool(
            clean_upload_image, raw_bytes, 1536
        )
    
    # Free the original upload immediately
    del raw_bytes
    cleaned_kb = len(cleaned_bytes) / 1024
    
    # Log memory usage (ru_maxrss is in KB on Linux, bytes on macOS)
    try:
        peak_rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak_mb = peak_rss / 1024 if peak_rss < 1_000_000 else peak_rss / (1024 * 1024)
        logger.info(
            f"upload {orig_w}x{orig_h} {orig_mb:.1f}MB -> cleaned {clean_w}x{clean_h} {cleaned_kb:.0f}KB "
            f"peak_rss={peak_mb:.0f}MB"
        )
    except Exception:
        logger.info(f"upload {orig_w}x{orig_h} {orig_mb:.1f}MB -> cleaned {clean_w}x{clean_h} {cleaned_kb:.0f}KB")
    
    # Save cleaned bytes to storage
    original_image_path = await StorageService.save_upload_bytes(
        cleaned_bytes,
        content_type=image.content_type or "image/jpeg",
        filename=image.filename or "room.jpg"
    )
    
    repository = GenerationRepository(db)
    service = AnalysisService(repository)
    
    response = await service.create_analysis(
        image_bytes=cleaned_bytes,
        mime_type="image/jpeg",  # cleaned image is always JPEG
        style_id=style,
        original_image_path=original_image_path,
        user_id=current_user.id
    )
    
    return response
