from __future__ import annotations
from datetime import datetime
from sqlalchemy import Integer, String, Float, Boolean, DateTime, ForeignKey, func, Index, BigInteger, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.session import Base

# Any column added/changed here REQUIRES: alembic revision --autogenerate -m "<description>"
# before merging — Base.metadata.create_all does NOT alter existing tables in production.
class User(Base):
    __tablename__ = "users"
    
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    firebase_uid: Mapped[str] = mapped_column(String, unique=True, nullable=False, index=True)
    email: Mapped[str] = mapped_column(String, unique=True, nullable=False)
    display_name: Mapped[str | None] = mapped_column(String, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(String, nullable=True)
    username: Mapped[str | None] = mapped_column(String, unique=True, nullable=True, index=True)
    bio: Mapped[str | None] = mapped_column(String, nullable=True)
    active_text_provider: Mapped[str | None] = mapped_column(String, nullable=True, default="gemini")
    active_image_provider: Mapped[str | None] = mapped_column(String, nullable=True, default="replicate")
    theme_preference: Mapped[str] = mapped_column(String, default="system", nullable=False)
    email_notifications: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1", nullable=False)
    profile_completed: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    preferences_json: Mapped[str | None] = mapped_column(String, nullable=True)
    currency: Mapped[str | None] = mapped_column(String, nullable=True)
    units: Mapped[str | None] = mapped_column(String, nullable=True)
    has_seen_tour: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    last_login_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    generations: Mapped[list["Generation"]] = relationship(
        "Generation",
        back_populates="owner",
        cascade="all, delete-orphan",
        foreign_keys="[Generation.user_id]",
        lazy="selectin"
    )

class Generation(Base):
    __tablename__ = "generations"

    __table_args__ = (
        Index('ix_generations_user_status', 'user_id', 'status', 'created_at'),
        Index('ix_generations_parent', 'parent_generation_id'),
        Index('ix_generations_root_status', 'root_id', 'status'),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    root_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    title: Mapped[str | None] = mapped_column(String, nullable=True)
    favorite: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
    original_image_path: Mapped[str] = mapped_column(String, nullable=False)
    original_width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    original_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_hash: Mapped[str | None] = mapped_column(String, index=True, nullable=True)
    room_type_detected: Mapped[str | None] = mapped_column(String, nullable=True)
    room_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    style: Mapped[str] = mapped_column(String, nullable=False)
    redesign_prompt: Mapped[str | None] = mapped_column(String, nullable=True)
    change_summary: Mapped[str | None] = mapped_column(String, nullable=True)
    options_json: Mapped[str | None] = mapped_column(String, nullable=True)
    scan_json: Mapped[str | None] = mapped_column(String, nullable=True)
    design_json: Mapped[str | None] = mapped_column(String, nullable=True)
    prompt_text: Mapped[str | None] = mapped_column(String, nullable=True)
    prompt_report_json: Mapped[str | None] = mapped_column(String, nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(String, nullable=True)
    analysis_json: Mapped[str | None] = mapped_column(String, nullable=True)
    parent_generation_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("generations.id"), nullable=True)
    provider: Mapped[str | None] = mapped_column(String, nullable=True)
    provider_version: Mapped[str | None] = mapped_column(String, nullable=True)
    model_used: Mapped[str | None] = mapped_column(String, nullable=True)
    model_version: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String, default="completed", nullable=False)
    stage: Mapped[str | None] = mapped_column(String, nullable=True)
    stage_detail: Mapped[str | None] = mapped_column(String, nullable=True)
    stage_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error: Mapped[str | None] = mapped_column(String, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String, nullable=True)
    error_message: Mapped[str | None] = mapped_column(String, nullable=True)
    error_detail: Mapped[str | None] = mapped_column(String, nullable=True)
    processing_time_sec: Mapped[float] = mapped_column(Float, nullable=False)
    structure_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    take: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)
    share_token: Mapped[str | None] = mapped_column(String, unique=True, nullable=True)
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    selected_variation_id: Mapped[int | None] = mapped_column(
        Integer, 
        ForeignKey("variations.id", use_alter=True, name="fk_generation_selected_variation_id"), 
        nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    owner: Mapped[User | None] = relationship(
        "User",
        back_populates="generations",
        foreign_keys=[user_id],
        lazy="selectin"
    )

    # One Generation has many Variations (with cascading delete)
    variations: Mapped[list[Variation]] = relationship(
        "Variation",
        back_populates="generation",
        cascade="all, delete-orphan",
        foreign_keys="[Variation.generation_id]",
        lazy="selectin"
    )

    # Allow mapping to the specific selected variation
    selected_variation: Mapped[Variation | None] = relationship(
        "Variation",
        foreign_keys=[selected_variation_id],
        post_update=True,
        lazy="selectin"
    )

class Variation(Base):
    __tablename__ = "variations"

    __table_args__ = (
        Index('ix_variations_generation_id', 'generation_id'),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    generation_id: Mapped[int] = mapped_column(
        Integer, 
        ForeignKey("generations.id", ondelete="CASCADE"), 
        nullable=False
    )
    image_path: Mapped[str] = mapped_column(String, nullable=False)
    thumb_path: Mapped[str | None] = mapped_column(String, nullable=True)
    medium_path: Mapped[str | None] = mapped_column(String, nullable=True)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seed: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    generation: Mapped["Generation"] = relationship(
        "Generation",
        back_populates="variations",
        foreign_keys=[generation_id],
        lazy="selectin"
    )

# Any column added/changed here REQUIRES: alembic revision --autogenerate -m "<description>"
# before merging — Base.metadata.create_all does NOT alter existing tables in production.
class UserApiKeys(Base):
    __tablename__ = "user_api_keys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String, nullable=False) # e.g. "gemini", "replicate", "groq"
    encrypted_key: Mapped[str] = mapped_column(String, nullable=False)
    preferred_text_model: Mapped[str | None] = mapped_column(String, nullable=True)
    preferred_image_model: Mapped[str | None] = mapped_column(String, nullable=True)
    text_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    image_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])


class UsageDaily(Base):
    __tablename__ = "usage_daily"
    __table_args__ = (
        UniqueConstraint("user_id", "day", name="uq_usage_daily_user_day"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    day: Mapped[str] = mapped_column(String, nullable=False)
    count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

