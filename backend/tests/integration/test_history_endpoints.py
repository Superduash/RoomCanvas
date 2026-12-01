import pytest
from app.repositories.generation_repository import GenerationRepository

@pytest.mark.asyncio
async def test_history_endpoints_workflow(client, db):
    from app.database.models import User
    # Explicitly create and commit the mock user so it exists before we create records or call endpoints
    user = User(
        firebase_uid="mock-uid",
        email="test@example.com",
        display_name="Test User"
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    
    repo = GenerationRepository(db, user_id=user.id)


    
    # 1. Populate DB
    gen = await repo.create_generation({
        "original_image_path": "uploads/img1.jpg",
        "style": "bohemian",
        "redesign_prompt": "Redesign room",
        "model_used": "flux-kontext-pro",
        "processing_time_sec": 12.3,
        "status": "completed"
    })
    vars_added = await repo.add_variations(gen.id, [{"image_path": "storage/generated/v1.png", "seed": 0}])
    
    # 2. list history
    resp = client.get("/api/history")
    assert resp.status_code == 200
    assert len(resp.json()) == 1
    assert resp.json()[0]["id"] == gen.id
    
    # 3. get legacy history detail
    resp = client.get(f"/api/history/{gen.id}")
    assert resp.status_code == 200
    assert resp.json()["style"] == "bohemian"
    
    # 4. get canonical generation detail
    resp = client.get(f"/api/generation/{gen.id}")
    assert resp.status_code == 200
    assert resp.json()["style"] == "bohemian"
    
    # 5. select variation
    resp = client.post(f"/api/history/{gen.id}/select/{vars_added[0].id}")
    assert resp.status_code == 200
    assert resp.json()["selected_variation_id"] == vars_added[0].id
    
    # 6. delete generation
    resp = client.delete(f"/api/history/{gen.id}")
    assert resp.status_code == 200
    assert resp.json() == {"deleted": True}
    
    # Verify DB is empty
    assert len(await repo.list_all()) == 0


@pytest.mark.asyncio
async def test_create_personal_project(client, db):
    import io
    from PIL import Image
    from unittest.mock import AsyncMock, patch

    buf = io.BytesIO()
    Image.new("RGB", (64, 48), color="tan").save(buf, format="JPEG")
    buf.seek(0)

    with patch("app.services.storage_service.StorageService.save_upload_bytes", new=AsyncMock(return_value="uploads/personal_test.jpg")):
        resp = client.post(
            "/api/projects/personal",
            files={"image": ("my_room.jpg", buf, "image/jpeg")},
            data={"name": "My Living Room"},
        )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "personal"
    assert body["title"] == "My Living Room"
    assert body["project_id"] == body["id"]
