"""
Resumable backfill script for existing Variation rows missing thumb_path, medium_path, width, height.
Usage: python scripts/backfill_images.py --batch-size 20
"""
import argparse
import asyncio
import io
import logging
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image
from sqlalchemy import select
from app.database.session import AsyncSessionLocal
from app.database.models import Variation
from app.services.storage_service import StorageService
from app.utils.image_utils import make_derivatives, _to_rgb_upright

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("backfill_images")


async def backfill(batch_size: int) -> None:
    processed = 0
    async with AsyncSessionLocal() as session:
        while True:
            stmt = (
                select(Variation)
                .where(Variation.thumb_path.is_(None))
                .limit(batch_size)
            )
            rows = (await session.execute(stmt)).scalars().all()
            if not rows:
                break

            for var in rows:
                try:
                    raw = await StorageService.download_bytes(
                        StorageService.resolve_public_url(var.image_path)
                    )
                    img = _to_rgb_upright(Image.open(io.BytesIO(raw)))
                    w, h = img.size
                    thumb_bytes, med_bytes = make_derivatives(raw)
                    stem = var.image_path.rsplit(".", 1)[0]
                    thumb_key = f"{stem}_thumb.webp"
                    med_key = f"{stem}_med.webp"

                    await asyncio.gather(
                        asyncio.to_thread(StorageService._upload_bytes, thumb_key, thumb_bytes, "image/webp"),
                        asyncio.to_thread(StorageService._upload_bytes, med_key, med_bytes, "image/webp"),
                    )

                    var.thumb_path = thumb_key
                    var.medium_path = med_key
                    var.width = w
                    var.height = h
                    processed += 1
                    logger.info(f"Backfilled variation id={var.id} ({w}x{h})")
                except Exception as exc:
                    logger.warning(f"Skipping variation id={var.id}: {exc}")

            await session.commit()

    logger.info(f"Backfill complete. Total variations updated: {processed}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Backfill WebP thumbnails for existing variations.")
    parser.add_argument("--batch-size", type=int, default=20)
    args = parser.parse_args()
    asyncio.run(backfill(args.batch_size))
