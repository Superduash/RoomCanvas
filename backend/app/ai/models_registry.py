from app.config import settings

SUPPORTED_MODELS = {
    "gemini": {
        "text": [
            {"id": "gemini-3.1-flash-lite", "label": "Gemini 3.1 Flash-Lite", "badge": "Default", "tier": "free"},
            {"id": "gemini-3.5-flash", "label": "Gemini 3.5 Flash", "badge": "Free", "tier": "free"},
            {"id": "gemini-2.5-flash-lite", "label": "Gemini 2.5 Flash-Lite", "badge": "Free", "tier": "free"},
        ],
        "image": [
            {
                "id": "gemini-3.1-flash-image",
                "label": "Nano Banana 2",
                "badge": "Default",
                "tier": "paid",
                "price_note": "about $0.067 per picture",
                "image_size": ["0.5K", "1K", "2K", "4K"],
                "max_input_images": 14,
                "edit": True,
            },
            {
                "id": "gemini-2.5-flash-image",
                "label": "Nano Banana",
                "badge": "Paid",
                "tier": "paid",
                "price_note": "about $0.039 per picture",
                "image_size": [],
                "max_input_images": 14,
                "edit": True,
            },
        ],
    },
    "groq": {
        "text": [
            {"id": "llama-3.1-8b-instant", "label": "Llama 3.1 8B Instant", "badge": "Default", "tier": "free"},
            {"id": "meta-llama/llama-4-scout-17b-16e-instruct", "label": "Llama 4 Scout 17B", "badge": "Free", "tier": "free"},
        ],
        "image": [],
    },
    "replicate": {
        "text": [],
        "image": [
            {
                "id": "black-forest-labs/flux-kontext-pro",
                "label": "Flux Kontext Pro",
                "badge": "Default",
                "tier": "paid",
                "price_note": "pay per image on Replicate",
                "image_size": [],
                "max_input_images": 1,
                "edit": True,
            },
        ],
    },
    "cloudflare": {
        "text": [],
        "image": [
            {
                "id": "@cf/black-forest-labs/flux-2-klein-4b",
                "label": "FLUX.2 Klein 4B",
                "badge": "Free",
                "tier": "free",
                "price_note": "10,000 Neurons/day free (resets 00:00 UTC)",
                "image_size": [],
                "max_input_images": 1,
                "edit": True,
            },
        ],
    },
}


def get_public_models() -> dict:
    """Return models for frontend pickers, hiding Groq when ENABLE_GROQ is false."""
    if settings.ENABLE_GROQ:
        return SUPPORTED_MODELS
    return {k: v for k, v in SUPPORTED_MODELS.items() if k != "groq"}


def get_model_capabilities(provider: str, model_id: str, model_type: str = "image") -> dict:
    for m in SUPPORTED_MODELS.get(provider, {}).get(model_type, []):
        if m["id"] == model_id:
            return m
    return {}


def is_model_supported(provider: str, model_id: str, model_type: str = "text") -> bool:
    """Check if a model exists in the supported registry."""
    if provider not in SUPPORTED_MODELS:
        return False
    models_list = SUPPORTED_MODELS[provider].get(model_type, [])
    return any(m["id"] == model_id for m in models_list)
