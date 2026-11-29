"""
Cloudflare Workers AI image-edit provider (FLUX.2 [klein] 4B).

Drop into: backend/app/ai/providers/cloudflare_provider.py

Same contract as ReplicateProvider/GeminiProvider:
    generate()/refine() -> (url_or_data_uri, seed)
StorageService.download_bytes() already understands data: URIs, so nothing
downstream needs to change.

Free tier: 10,000 Neurons/day, resets 00:00 UTC (5:30 AM IST), no card needed.
"""
import base64
import io
import logging
import random

import httpx
from PIL import Image

from app.ai.providers.base_provider import GenerationProvider
from app.config import settings
from app.utils.error_mapper import ProviderAppError

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "@cf/black-forest-labs/flux-2-klein-4b"
MAX_INPUT_SIDE = 512     # Workers AI caps reference images at 512px
MAX_OUTPUT_SIDE = 1024   # ~84 Neurons for a 4:3 image -> ~110+ free images/day
API_BASE = "https://api.cloudflare.com/client/v4/accounts"


def _round16(v: float) -> int:
    return max(256, min(1920, int(round(v / 16.0)) * 16))


def _shrink_for_input(image_bytes: bytes) -> tuple[bytes, int, int]:
    """Return (jpeg bytes <=512px, out_width, out_height) preserving aspect ratio."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = img.convert("RGB")
        w, h = img.size
        scale_out = MAX_OUTPUT_SIDE / max(w, h)
        out_w, out_h = _round16(w * scale_out), _round16(h * scale_out)

        img.thumbnail((MAX_INPUT_SIDE, MAX_INPUT_SIDE), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=92)
        return buf.getvalue(), out_w, out_h


def _sniff_mime(raw: bytes) -> str:
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return "image/jpeg"


class CloudflareProvider(GenerationProvider):
    def __init__(
        self,
        account_id: str | None = None,
        api_token: str | None = None,
        model: str | None = None,
    ):
        self.account_id = account_id or settings.CF_ACCOUNT_ID
        self.api_token = api_token or settings.CF_API_TOKEN
        if not self.account_id or not self.api_token:
            raise ProviderAppError(
                "NEEDS_KEY", "No Cloudflare credentials configured.", False,
                "Missing CF_ACCOUNT_ID / CF_API_TOKEN", 401,
            )
        self.model = model or DEFAULT_MODEL

    async def _edit(self, image_bytes: bytes, prompt: str, seed: int | None) -> tuple[str, int]:
        if seed is None:
            seed = random.randint(0, 2**31 - 1)

        small, out_w, out_h = _shrink_for_input(image_bytes)
        url = f"{API_BASE}/{self.account_id}/ai/run/{self.model}"

        logger.info(f"Calling Cloudflare {self.model} {out_w}x{out_h}")
        async with httpx.AsyncClient(timeout=settings.CF_TIMEOUT_SECONDS) as client:
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {self.api_token}"},
                # files= forces multipart/form-data, which this model requires
                files={"input_image_0": ("room.jpg", small, "image/jpeg")},
                data={
                    "prompt": prompt,
                    "width": str(out_w),
                    "height": str(out_h),
                    "seed": str(seed),
                },
            )

        if resp.status_code != 200:
            self._raise_for_status(resp)

        body = resp.json()
        result = body.get("result", body)
        b64 = result.get("image") if isinstance(result, dict) else None
        if not b64:
            raise ProviderAppError(
                "NO_IMAGE", "The AI answered with text but no picture. Try again.",
                True, f"Empty image in response: {str(body)[:300]}", 502,
            )
        mime = _sniff_mime(base64.b64decode(b64[:64] + "=" * (-len(b64[:64]) % 4)))
        return f"data:{mime};base64,{b64}", seed

    @staticmethod
    def _raise_for_status(resp: httpx.Response) -> None:
        raw = resp.text[:500]
        lower = raw.lower()
        code = resp.status_code
        if code in (401, 403):
            raise ProviderAppError("KEY_INVALID", "Cloudflare credentials were rejected.", False, raw, 401)
        if code == 429 or "neurons" in lower or "daily free allocation" in lower:
            raise ProviderAppError(
                "RATE_LIMIT",
                "The free daily image allowance is used up. It resets at 00:00 UTC (5:30 AM IST). Try again later.",
                False, raw, 429,
            )
        if "nsfw" in lower or "flagged" in lower or "safety" in lower:
            raise ProviderAppError("SAFETY_BLOCKED", "The AI wouldn't use this photo. Try a different one.", False, raw, 400)
        if code >= 500:
            raise ProviderAppError("PROVIDER_DOWN", "The AI service isn't answering right now. Try again in a few minutes.", True, raw, 503)
        raise ProviderAppError("UNKNOWN", "Something went wrong on our side. Try again.", True, raw, code)

    async def generate(self, image_bytes: bytes, mime_type: str, prompt: str, seed: int = None) -> tuple[str, int]:
        return await self._edit(image_bytes, prompt, seed)

    async def refine(self, image_bytes: bytes, mime_type: str, instruction: str, seed: int = None) -> tuple[str, int]:
        return await self._edit(image_bytes, instruction, seed)
