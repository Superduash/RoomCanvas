import asyncio
import base64
import io
import json
import logging
import re
import time
from dataclasses import dataclass

from google import genai
from google.genai import types
from PIL import Image

from app.ai.models_registry import get_model_capabilities
from app.ai.prompt_builder import get_analysis_prompt
from app.ai.prompts.schemas import ANALYSIS_RESPONSE_SCHEMA
from app.ai.providers.base_provider import AnalysisProvider, GenerationProvider
from app.config import settings
from app.utils.error_mapper import ProviderAppError, map_provider_error

logger = logging.getLogger(__name__)

SUPPORTED_ASPECT_RATIOS: list[tuple[str, float]] = [
    ("1:1", 1.0),
    ("1:4", 0.25),
    ("1:8", 0.125),
    ("2:3", 2 / 3),
    ("3:2", 1.5),
    ("3:4", 0.75),
    ("4:1", 4.0),
    ("4:3", 4 / 3),
    ("4:5", 0.8),
    ("5:4", 1.25),
    ("8:1", 8.0),
    ("9:16", 9 / 16),
    ("16:9", 16 / 9),
    ("21:9", 21 / 9),
]

# Remember unavailable models for 10 minutes
_BAD_MODELS: dict[str, float] = {}
_BAD_MODEL_TTL = 600.0


def _is_model_cooled_down(model_id: str) -> bool:
    ts = _BAD_MODELS.get(model_id)
    if ts is None:
        return False
    if time.monotonic() - ts > _BAD_MODEL_TTL:
        _BAD_MODELS.pop(model_id, None)
        return False
    return True


def _mark_model_bad(model_id: str) -> None:
    _BAD_MODELS[model_id] = time.monotonic()


def closest_aspect_ratio(image_bytes: bytes) -> str:
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            w, h = img.size
            if h <= 0:
                return "4:3"
            ratio = w / h
            return min(SUPPORTED_ASPECT_RATIOS, key=lambda item: abs(item[1] - ratio))[0]
    except Exception:
        return "4:3"


def _extract_retry_delay_seconds(exc: Exception) -> float | None:
    m = re.search(r"retry(?:delay| in)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*s", str(exc), re.IGNORECASE)
    if m:
        return min(20.0, float(m.group(1)))
    return None


@dataclass
class GeneratedImage:
    bytes: bytes
    mime: str


class GeminiProvider(AnalysisProvider, GenerationProvider):
    def __init__(self, api_key: str | None = None, model: str | None = None):
        self.api_key = api_key or settings.GEMINI_API_KEY
        if not self.api_key:
            raise ProviderAppError("NEEDS_KEY", "No Gemini API key configured.", False, "Missing GEMINI_API_KEY", 401)
        self.client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=settings.GEMINI_TIMEOUT_SECONDS * 1000),
        )
        self.model_name = model or settings.GEMINI_SCAN_MODEL or settings.GEMINI_TEXT_MODEL_DEFAULT
        self.model = self.model_name

    def _candidate_models(self, kind: str) -> list[str]:
        if kind == "image":
            raw_fallbacks = [m.strip() for m in settings.GEMINI_IMAGE_FALLBACKS.split(",") if m.strip()]
            primary = self.model_name or settings.GEMINI_IMAGE_MODEL
        else:
            raw_fallbacks = [m.strip() for m in settings.GEMINI_SCAN_FALLBACKS.split(",") if m.strip()]
            primary = self.model_name or settings.GEMINI_SCAN_MODEL

        ordered = [primary] + [m for m in raw_fallbacks if m != primary]
        available = [m for m in ordered if not _is_model_cooled_down(m)]
        return available or [primary]

    async def edit(
        self,
        image_bytes: bytes,
        mime: str,
        prompt: str,
        aspect_ratio: str | None = None,
        extra_images: list[bytes] = (),
    ) -> GeneratedImage:
        ratio = aspect_ratio or closest_aspect_ratio(image_bytes)
        models = self._candidate_models("image")
        last_err: ProviderAppError | None = None

        for model_id in models:
            caps = get_model_capabilities("gemini", model_id, "image")
            supports_size = bool(caps.get("image_size"))
            max_extra = max(0, int(caps.get("max_input_images", 1)) - 1)
            extra_parts = [
                types.Part.from_bytes(data=b, mime_type="image/jpeg")
                for b in list(extra_images)[:max_extra]
            ]

            current_prompt = prompt
            for attempt in range(1, 4):
                try:
                    parts = [types.Part.from_bytes(data=image_bytes, mime_type=mime), *extra_parts, current_prompt]
                    img_cfg_kwargs: dict = {"aspect_ratio": ratio}
                    if supports_size and settings.GEMINI_IMAGE_SIZE in caps.get("image_size", []):
                        img_cfg_kwargs["image_size"] = settings.GEMINI_IMAGE_SIZE

                    cfg = types.GenerateContentConfig(
                        response_modalities=["TEXT", "IMAGE"],
                        image_config=types.ImageConfig(**img_cfg_kwargs),
                    )
                    resp = await asyncio.wait_for(
                        self.client.aio.models.generate_content(
                            model=model_id,
                            contents=parts,
                            config=cfg,
                        ),
                        timeout=settings.GEMINI_TIMEOUT_SECONDS,
                    )

                    block = getattr(getattr(resp, "prompt_feedback", None), "block_reason", None)
                    if block:
                        raise ProviderAppError("SAFETY_BLOCKED", "The AI wouldn't use this photo. Try a different one.", False, f"block_reason={block}", 400)

                    for cand in (resp.candidates or []):
                        content = getattr(cand, "content", None)
                        for p in (getattr(content, "parts", None) or []):
                            inline = getattr(p, "inline_data", None)
                            if inline and getattr(inline, "data", None):
                                self.model_name = model_id
                                self.model = model_id
                                return GeneratedImage(
                                    bytes=inline.data,
                                    mime=inline.mime_type or "image/jpeg",
                                )

                    # No image returned -> retry once with a direct, simpler prompt
                    if attempt == 1:
                        logger.warning(f"Gemini {model_id} returned text only; retrying once with simpler prompt.")
                        current_prompt = (
                            f"{prompt}\n\nEdit the provided room photo directly and return the edited image. "
                            "Do not change any walls, windows, or doors."
                        )
                        continue
                    raise ProviderAppError("NO_IMAGE", "The AI answered with text but no picture. Try again.", True, "Empty image parts", 502)

                except Exception as exc:
                    mapped = map_provider_error(exc, "gemini", model_id, "image")
                    last_err = mapped
                    if mapped.code == "MODEL_UNAVAILABLE":
                        logger.warning(f"Model {model_id} unavailable; cooling down 10m and trying fallback.")
                        _mark_model_bad(model_id)
                        break
                    if not mapped.can_retry or attempt >= 3:
                        raise mapped
                    delay = _extract_retry_delay_seconds(exc) or min(20.0, float(2 ** attempt))
                    logger.warning(f"Gemini {model_id} attempt {attempt} failed ({mapped.code}); retrying in {delay:.1f}s")
                    await asyncio.sleep(delay)

        raise last_err or ProviderAppError("UNKNOWN", "Something went wrong on our side. Try again.", True, "Exhausted models", 500)

    async def generate(self, image_bytes: bytes, mime_type: str, prompt: str, seed: int = None) -> tuple[str, int | None]:
        result = await self.edit(image_bytes, mime_type, prompt)
        b64 = base64.b64encode(result.bytes).decode("utf-8")
        return (f"data:{result.mime};base64,{b64}", None)

    async def refine(self, image_bytes: bytes, mime_type: str, instruction: str, seed: int = None) -> tuple[str, int | None]:
        result = await self.edit(image_bytes, mime_type, instruction)
        b64 = base64.b64encode(result.bytes).decode("utf-8")
        return (f"data:{result.mime};base64,{b64}", None)

    async def generate_json(
        self,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        schema=None,
        timeout_seconds: int = 12,
    ) -> dict:
        models = self._candidate_models("text")
        last_err: ProviderAppError | None = None

        for model_id in models:
            for attempt in range(1, 3):
                try:
                    image_part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
                    cfg_kwargs: dict = {
                        "response_mime_type": "application/json",
                        "temperature": 0.2,
                    }
                    if schema is not None:
                        cfg_kwargs["response_schema"] = schema
                    cfg = types.GenerateContentConfig(**cfg_kwargs)

                    resp = await asyncio.wait_for(
                        self.client.aio.models.generate_content(
                            model=model_id,
                            contents=[image_part, prompt],
                            config=cfg,
                        ),
                        timeout=timeout_seconds,
                    )
                    parsed = getattr(resp, "parsed", None)
                    if parsed is not None:
                        if hasattr(parsed, "model_dump"):
                            return parsed.model_dump()
                        if isinstance(parsed, dict):
                            return parsed

                    text = getattr(resp, "text", None)
                    if not text:
                        raise ValueError("Empty JSON response from Gemini")
                    return json.loads(text)
                except Exception as exc:
                    mapped = map_provider_error(exc, "gemini", model_id, "text")
                    last_err = mapped
                    if mapped.code == "MODEL_UNAVAILABLE":
                        _mark_model_bad(model_id)
                        break
                    if not mapped.can_retry and not isinstance(exc, (json.JSONDecodeError, ValueError)):
                        raise mapped
                    if attempt < 2:
                        await asyncio.sleep(1.0)

        raise last_err or ProviderAppError("UNKNOWN", "Could not analyze image.", True, "Exhausted scan models", 500)

    async def analyze_room(
        self, image_bytes: bytes, mime_type: str, style_hint: str,
        currency: str = "USD", units: str = "imperial", previous_items: list[str] | None = None,
    ) -> dict:
        prompt = get_analysis_prompt(style_hint, currency, units, previous_items)
        return await self.generate_json(
            image_bytes,
            mime_type,
            prompt,
            schema=ANALYSIS_RESPONSE_SCHEMA,
            timeout_seconds=30,
        )

    async def generate_chat_reply(
        self,
        system_prompt: str,
        messages: list[dict],
        image_bytes: bytes | None = None,
        mime_type: str = "image/jpeg",
        timeout_seconds: int = 20,
    ) -> str:
        models = self._candidate_models("text")
        last_err: ProviderAppError | None = None

        transcript_lines = []
        for m in messages[-8:]:
            role = "User" if m.get("role") == "user" else "Assistant"
            transcript_lines.append(f"{role}: {str(m.get('content') or '').strip()}")
        prompt_text = f"{system_prompt}\n\nConversation:\n" + "\n".join(transcript_lines) + "\nAssistant:"

        for model_id in models:
            for attempt in range(1, 3):
                try:
                    contents: list = []
                    if image_bytes is not None:
                        contents.append(types.Part.from_bytes(data=image_bytes, mime_type=mime_type))
                    contents.append(prompt_text)

                    cfg = types.GenerateContentConfig(temperature=0.3, max_output_tokens=900)
                    resp = await asyncio.wait_for(
                        self.client.aio.models.generate_content(
                            model=model_id,
                            contents=contents,
                            config=cfg,
                        ),
                        timeout=timeout_seconds,
                    )
                    text = (getattr(resp, "text", None) or "").strip()
                    if not text:
                        raise ValueError("Empty response from Gemini")
                    return text
                except Exception as exc:
                    mapped = map_provider_error(exc, "gemini", model_id, "text")
                    last_err = mapped
                    if mapped.code == "MODEL_UNAVAILABLE":
                        _mark_model_bad(model_id)
                        break
                    if not mapped.can_retry and not isinstance(exc, ValueError):
                        raise mapped
                    if attempt < 2:
                        await asyncio.sleep(0.8)

        raise last_err or ProviderAppError("UNKNOWN", "Could not generate reply.", True, "Exhausted chat models", 500)
