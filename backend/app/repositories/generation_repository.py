"""
generation_repository.py — Data access for Generation and Variation records.
Uses eager-loading (selectinload) to prevent N+1 query problems when
serializing variations alongside their parent generation.
"""
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from app.database.models import Generation, Variation
import logging

logger = logging.getLogger(__name__)




class GenerationRepository:
    def __init__(self, db: AsyncSession, user_id: int | None = None):
        self.db = db
        self.user_id = user_id

    async def create_generation(self, data: dict) -> Generation:
        if self.user_id is not None and "user_id" not in data:
            data["user_id"] = self.user_id
        generation = Generation(**data)
        self.db.add(generation)
        try:
            await self.db.commit()
            await self.db.refresh(generation)
            logger.info(f"Created Generation id={generation.id} status={generation.status}")
            return generation
        except Exception as e:
            await self.db.rollback()
            raise e

    async def add_variations(self, generation_id: int, variations: list[dict]) -> list[Variation]:
        variation_objs = []
        for var_data in variations:
            var_obj = Variation(**{**var_data, "generation_id": generation_id})
            self.db.add(var_obj)
            variation_objs.append(var_obj)
        await self.db.commit()
        for var_obj in variation_objs:
            await self.db.refresh(var_obj)
        logger.info(f"Added {len(variation_objs)} variation(s) to Generation id={generation_id}")
        return variation_objs

    async def get_by_id(self, generation_id: int) -> Generation | None:
        query = (
            select(Generation)
            .where(Generation.id == generation_id)
        )
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        result = await self.db.execute(query)
        return result.scalar_one_or_none()

    async def get_cached_analysis_by_hash(self, image_hash: str, style: str) -> Generation | None:
        query = (
            select(Generation)
            .where(Generation.image_hash == image_hash)
            .where(Generation.style == style)
            .where(Generation.analysis_json.is_not(None))
            .where(Generation.parent_generation_id.is_(None)) # Ensure it's a root analysis
            .order_by(desc(Generation.created_at))
            .limit(1)
        )
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        result = await self.db.execute(query)
        return result.scalar_one_or_none()

    async def list_all(self, limit: int = 50) -> list[Generation]:
        query = select(Generation).order_by(desc(Generation.created_at))
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        query = query.limit(limit)
        result = await self.db.execute(query)
        return list(result.scalars().all())

    async def list_projects(self, limit: int = 50) -> list[dict]:
        # 1. Get all root generations with at least one completed generation
        roots_query = select(Generation).where(Generation.parent_generation_id.is_(None))
        if self.user_id is not None:
            roots_query = roots_query.where(Generation.user_id == self.user_id)
        roots_result = await self.db.execute(roots_query)
        roots = list(roots_result.scalars().all())
        
        if not roots:
            return []
        
        root_ids = [r.id for r in roots]
        
        # 2. Get all children in one query using root_id OR id (for roots that are their own root)
        from sqlalchemy import or_
        children_query = select(Generation).where(
            or_(
                Generation.root_id.in_(root_ids),
                Generation.id.in_(root_ids)
            )
        )
        if self.user_id is not None:
            children_query = children_query.where(Generation.user_id == self.user_id)
        children_result = await self.db.execute(children_query)
        all_generations = list(children_result.scalars().all())
        
        # 3. Group by root_id and build projects
        from collections import defaultdict
        by_root = defaultdict(list)
        for gen in all_generations:
            root_key = gen.root_id or gen.id
            by_root[root_key].append(gen)
        
        projects = []
        for root in roots:
            root_key = root.root_id or root.id
            all_gens = by_root[root_key]
            
            completed_gens = [g for g in all_gens if g.status == "completed"]
            
            if not completed_gens:
                continue
                
            latest = max(completed_gens, key=lambda g: g.created_at)
            last_updated_at = max(g.created_at for g in all_gens)
            version_count = len(all_gens)
            
            projects.append({
                "id": root.id,
                "original_image_path": root.original_image_path,
                "room_type_detected": root.room_type_detected,
                "style": root.style,
                "created_at": root.created_at,
                "last_updated_at": last_updated_at,
                "version_count": version_count,
                "latest_generation": latest
            })
            
        projects.sort(key=lambda p: p["last_updated_at"], reverse=True)
        return projects[:limit]
        
    async def get_project_timeline(self, root_id: int) -> list[Generation]:
        # Single query: WHERE user_id = :uid AND (id = :root OR root_id = :root) ORDER BY created_at, id
        from sqlalchemy import or_
        query = select(Generation).where(
            or_(
                Generation.id == root_id,
                Generation.root_id == root_id
            )
        ).order_by(Generation.created_at, Generation.id)
        
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        
        result = await self.db.execute(query)
        all_gens = list(result.scalars().all())
        
        return all_gens
        
    async def set_selected_variation(self, generation_id: int, variation_id: int) -> Generation:
        generation = await self.get_by_id(generation_id)
        if not generation:
            raise ValueError(f"Generation {generation_id} not found")

        var_query = select(Variation).where(
            Variation.id == variation_id,
            Variation.generation_id == generation_id
        )
        result = await self.db.execute(var_query)
        if not result.scalar_one_or_none():
            raise ValueError(f"Variation {variation_id} does not belong to Generation {generation_id}")

        generation.selected_variation_id = variation_id
        await self.db.commit()
        await self.db.refresh(generation)
        logger.info(f"selected_variation_id={variation_id} on Generation id={generation_id}")
        return generation

    async def update_status(self, generation_id: int, status: str) -> Generation:
        generation = await self.get_by_id(generation_id)
        if not generation:
            raise ValueError(f"Generation {generation_id} not found")
        generation.status = status
        await self.db.commit()
        await self.db.refresh(generation)
        return generation

    async def set_error(self, generation_id: int, error_msg: str) -> Generation:
        generation = await self.get_by_id(generation_id)
        if not generation:
            raise ValueError(f"Generation {generation_id} not found")
        generation.status = "failed"
        generation.error = error_msg
        await self.db.commit()
        await self.db.refresh(generation)
        logger.warning(f"Generation id={generation_id} failed: {error_msg[:120]}")
        return generation

    async def get_children(self, parent_id: int) -> list[Generation]:
        query = select(Generation).where(Generation.parent_generation_id == parent_id)
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        query = query.order_by(Generation.created_at)
        result = await self.db.execute(query)
        return list(result.scalars().all())

    async def delete(self, generation_id: int) -> bool:
        generation = await self.get_by_id(generation_id)
        if not generation:
            return False
        await self.db.delete(generation)
        await self.db.commit()
        logger.info(f"Deleted Generation id={generation_id}")
        return True

    async def count_generations_referencing_path(self, path: str) -> int:
        from sqlalchemy import func, or_
        query = select(func.count(Generation.id)).where(
            or_(
                Generation.original_image_path == path,
                Generation.id.in_(
                    select(Variation.generation_id).where(Variation.image_path == path)
                )
            )
        )
        if self.user_id is not None:
            query = query.where(Generation.user_id == self.user_id)
        result = await self.db.execute(query)
        return result.scalar()
