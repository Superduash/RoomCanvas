import logging
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.database.models import UserApiKeys
from app.config import settings
from app.ai.models_registry import is_model_supported

logger = logging.getLogger(__name__)

class KeyService:
    def __init__(self, db: AsyncSession, user_id: int | None = None):
        self.db = db
        self.user_id = user_id
        self._fernet = None
        if settings.FERNET_SECRET_KEY:
            try:
                self._fernet = Fernet(settings.FERNET_SECRET_KEY.encode())
            except Exception as e:
                logger.error(f"Failed to initialize Fernet with provided key: {e}")

    def _encrypt(self, plain_text: str) -> str:
        if not self._fernet:
            raise ValueError("Encryption is not configured (FERNET_SECRET_KEY missing)")
        return self._fernet.encrypt(plain_text.encode()).decode()

    def _decrypt(self, encrypted_text: str) -> str:
        if not self._fernet:
            raise ValueError("Encryption is not configured")
        try:
            return self._fernet.decrypt(encrypted_text.encode()).decode()
        except InvalidToken:
            raise ValueError("Failed to decrypt the key (invalid token)")

    def _resolve_supported_models(self, provider: str, pref_text: str | None, pref_img: str | None) -> tuple[str | None, str | None, bool]:
        """Returns (valid_text_model, valid_image_model, needs_commit)."""
        needs_commit = False
        
        if pref_text and not is_model_supported(provider, pref_text, "text"):
            if provider == "gemini":
                pref_text = settings.GEMINI_TEXT_MODEL_DEFAULT
            elif provider == "groq":
                pref_text = settings.GROQ_TEXT_MODEL_DEFAULT
            needs_commit = True
            
        if pref_img and not is_model_supported(provider, pref_img, "image"):
            if provider == "gemini":
                pref_img = settings.GEMINI_IMAGE_MODEL_DEFAULT
            elif provider == "replicate":
                pref_img = settings.REPLICATE_IMAGE_MODEL_DEFAULT
            needs_commit = True
            
        return pref_text, pref_img, needs_commit

    async def get_user_key(self, provider: str) -> tuple[str | None, str | None, str | None]:
        """Returns (api_key, preferred_text_model, preferred_image_model) for the given provider for the current user."""
        if not self.user_id:
            return None, None, None
            
        query = select(UserApiKeys).where(
            UserApiKeys.user_id == self.user_id,
            UserApiKeys.provider == provider
        )
        result = await self.db.execute(query)
        record = result.scalar_one_or_none()
        
        if record:
            try:
                decrypted_key = self._decrypt(record.encrypted_key)
                # Graceful fallback for legacy models with DB auto-correction
                pref_text, pref_img, needs_commit = self._resolve_supported_models(
                    provider, record.preferred_text_model, record.preferred_image_model
                )
                
                if needs_commit:
                    record.preferred_text_model = pref_text
                    record.preferred_image_model = pref_img
                    await self.db.commit()
                    
                return decrypted_key, pref_text, pref_img
            except Exception as e:
                logger.error(f"Could not decrypt key for user {self.user_id} provider {provider}: {e}")
                return None, None, None
        return None, None, None
    
    async def get_cloudflare_credentials(self) -> tuple[str | None, str | None]:
        """Returns (account_id, api_token) for Cloudflare provider."""
        import json
        if not self.user_id:
            return None, None
        
        query = select(UserApiKeys).where(
            UserApiKeys.user_id == self.user_id,
            UserApiKeys.provider == "cloudflare"
        )
        result = await self.db.execute(query)
        record = result.scalar_one_or_none()
        
        if record:
            try:
                decrypted = self._decrypt(record.encrypted_key)
                # Cloudflare stores credentials as JSON: {"account_id": "...", "api_token": "..."}
                creds = json.loads(decrypted)
                return creds.get("account_id"), creds.get("api_token")
            except Exception as e:
                logger.error(f"Could not decrypt Cloudflare credentials for user {self.user_id}: {e}")
                return None, None
        return None, None
        
    async def get_all_configured_providers(self) -> list[dict]:
        """Returns list of configured providers and their preferred models (no raw keys)."""
        if not self.user_id:
            return []
            
        query = select(UserApiKeys).where(UserApiKeys.user_id == self.user_id)
        result = await self.db.execute(query)
        records = result.scalars().all()
        
        async def _apply_fallback(r):
            pref_text, pref_img, needs_commit = self._resolve_supported_models(
                r.provider, r.preferred_text_model, r.preferred_image_model
            )
            
            if needs_commit:
                r.preferred_text_model = pref_text
                r.preferred_image_model = pref_img
                await self.db.commit()
                
            return {
                "provider": r.provider, 
                "preferred_text_model": pref_text, 
                "preferred_image_model": pref_img
            }

        return [await _apply_fallback(r) for r in records]

    async def save_key(self, provider: str, api_key: str | None = None, preferred_text_model: str | None = None, preferred_image_model: str | None = None, account_id: str | None = None) -> None:
        if not self.user_id:
            raise ValueError("User ID required to save key")

        # Normalise: treat empty/whitespace-only strings the same as None
        if api_key is not None and not api_key.strip():
            api_key = None
        
        # For Cloudflare, store both account_id and api_key as JSON
        if provider == "cloudflare":
            import json
            if not account_id or not api_key:
                # Allow partial updates if already configured
                query = select(UserApiKeys).where(
                    UserApiKeys.user_id == self.user_id,
                    UserApiKeys.provider == provider
                )
                result = await self.db.execute(query)
                existing = result.scalar_one_or_none()
                if not existing:
                    raise ValueError("Cloudflare requires both Account ID and API Token for first-time setup")
            if api_key and account_id:
                api_key = json.dumps({"account_id": account_id, "api_token": api_key})

        query = select(UserApiKeys).where(
            UserApiKeys.user_id == self.user_id,
            UserApiKeys.provider == provider
        )
        result = await self.db.execute(query)
        record = result.scalar_one_or_none()

        try:
            if record:
                # Only touch the encrypted key when a real value was provided
                if api_key:
                    record.encrypted_key = self._encrypt(api_key)
                if preferred_text_model is not None:
                    record.preferred_text_model = preferred_text_model
                if preferred_image_model is not None:
                    record.preferred_image_model = preferred_image_model
            else:
                if not api_key:
                    raise ValueError("API key is required for first-time setup")
                record = UserApiKeys(
                    user_id=self.user_id,
                    provider=provider,
                    encrypted_key=self._encrypt(api_key),
                    preferred_text_model=preferred_text_model,
                    preferred_image_model=preferred_image_model
                )
                self.db.add(record)

            await self.db.commit()
        except ValueError:
            raise  # propagate our own domain errors unchanged
        except Exception as e:
            await self.db.rollback()
            logger.exception(f"Database error saving key for user {self.user_id} provider {provider}: {e}")
            raise ValueError(f"Failed to persist API key: {e}") from e


    async def delete_key(self, provider: str) -> bool:
        if not self.user_id:
            return False
            
        query = select(UserApiKeys).where(
            UserApiKeys.user_id == self.user_id,
            UserApiKeys.provider == provider
        )
        result = await self.db.execute(query)
        record = result.scalar_one_or_none()
        
        if record:
            await self.db.delete(record)
            await self.db.commit()
            return True
        return False
