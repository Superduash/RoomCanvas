import json
import os
import pytest
from PIL import Image
from unittest.mock import AsyncMock, patch

from app.repositories.generation_repository import GenerationRepository
from app.utils.error_mapper import ProviderAppError


@pytest.mark.asyncio
async def test_design_chat_hybrid_grounding_and_errors(client, db):
    repo = GenerationRepository(db)
    os.makedirs("storage/generated", exist_ok=True)
    img = Image.new("RGB", (32, 32), color="beige")
    img.save("storage/generated/chat_test.png")

    parent = await repo.create_generation({
        "user_id": 1,
        "original_image_path": "storage/generated/chat_test.png",
        "style": "japandi",
        "redesign_prompt": "Japandi living room",
        "analysis_json": json.dumps({"room_type": "Living Room", "budget_summary": {"grand_total": {"min": 500, "max": 900}}}),
        "model_used": "gemini-3.1-flash-image",
        "processing_time_sec": 1.0,
        "status": "completed",
    })
    await repo.add_variations(parent.id, [{"image_path": "storage/generated/chat_test.png", "seed": 1}])

    child = await repo.create_generation({
        "user_id": 1,
        "parent_generation_id": parent.id,
        "root_id": parent.id,
        "original_image_path": "storage/generated/chat_test.png",
        "style": "japandi",
        "redesign_prompt": "make the sofa green",
        "analysis_json": parent.analysis_json,
        "model_used": "gemini-3.1-flash-image",
        "processing_time_sec": 1.0,
        "status": "completed",
    })
    await repo.add_variations(child.id, [{"image_path": "storage/generated/chat_test.png", "seed": 2}])
    await db.commit()

    mock_reply = AsyncMock(return_value="Based on the stored analysis, the budget is $500-$900.")

    with patch("app.routers.chat._resolve_gemini_provider") as mock_resolve:
        mock_prov = AsyncMock()
        mock_prov.generate_chat_reply = mock_reply
        mock_resolve.return_value = mock_prov

        # (a) General/budget question -> no vision needed
        r_general = client.post("/api/chat", json={
            "generation_id": parent.id,
            "message": "Why was this budget estimated?",
            "history": [],
        })
        assert r_general.status_code == 200
        assert r_general.json()["used_vision"] is False
        assert r_general.json()["stale_analysis_warning"] is False

        # (a2) Visual question + (b) follow-up history -> attaches image bytes and forwards history
        r_visual = client.post("/api/chat", json={
            "generation_id": parent.id,
            "message": "What colour are the walls in this photo?",
            "history": [
                {"role": "user", "content": "Why was this budget estimated?"},
                {"role": "assistant", "content": r_general.json()["reply"]},
            ],
        })
        assert r_visual.status_code == 200
        assert r_visual.json()["used_vision"] is True
        _, kwargs = mock_reply.call_args
        assert len(kwargs["messages"]) == 3
        assert kwargs["image_bytes"] is not None

        # (c) Child refinement -> stale_analysis_warning=True and system prompt labels inherited analysis
        r_child = client.post("/api/chat", json={
            "generation_id": child.id,
            "message": "What does the analysis say?",
            "history": [],
        })
        assert r_child.status_code == 200
        assert r_child.json()["stale_analysis_warning"] is True
        _, child_kwargs = mock_reply.call_args
        assert "INHERITED ORIGINAL/PARENT ROOM ANALYSIS" in child_kwargs["system_prompt"]

        # (d) Quota error (429) surfaces exact backend message
        mock_prov.generate_chat_reply = AsyncMock(
            side_effect=ProviderAppError("RATE_LIMIT", "Gemini quota exceeded. Try again shortly.", True, "429", 429)
        )
        r_quota = client.post("/api/chat", json={
            "generation_id": parent.id,
            "message": "Hello",
            "history": [],
        })
        assert r_quota.status_code == 429
        assert r_quota.json()["detail"] == "Gemini quota exceeded. Try again shortly."
