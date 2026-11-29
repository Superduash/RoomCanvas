"""part2_schema_foundation

Revision ID: a1b2c3d4e5f6
Revises: fc95fd8ccd29
Create Date: 2026-11-29 17:48:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 'fc95fd8ccd29'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema additively for Part 2 foundation."""
    # 1. Users table additions
    op.add_column('users', sa.Column('preferences_json', sa.String(), nullable=True))
    op.add_column('users', sa.Column('currency', sa.String(), nullable=True))
    op.add_column('users', sa.Column('units', sa.String(), nullable=True))
    op.add_column('users', sa.Column('has_seen_tour', sa.Boolean(), server_default='0', nullable=False))

    # 2. Generations table additions & nullable relaxations
    op.add_column('generations', sa.Column('root_id', sa.Integer(), nullable=True))
    op.create_index(op.f('ix_generations_root_id'), 'generations', ['root_id'], unique=False)
    op.add_column('generations', sa.Column('title', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('favorite', sa.Boolean(), server_default='0', nullable=False))
    op.add_column('generations', sa.Column('notes', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('original_width', sa.Integer(), nullable=True))
    op.add_column('generations', sa.Column('original_height', sa.Integer(), nullable=True))
    op.add_column('generations', sa.Column('change_summary', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('options_json', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('scan_json', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('design_json', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('prompt_text', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('prompt_report_json', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('stage', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('stage_started_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('generations', sa.Column('error_code', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('error_message', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('error_detail', sa.String(), nullable=True))
    op.add_column('generations', sa.Column('structure_score', sa.Float(), nullable=True))
    op.add_column('generations', sa.Column('take', sa.Integer(), server_default='1', nullable=False))
    op.add_column('generations', sa.Column('share_token', sa.String(), nullable=True))
    op.create_index('uq_generations_share_token', 'generations', ['share_token'], unique=True)
    op.add_column('generations', sa.Column('shared_at', sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table('generations') as batch_op:
        batch_op.alter_column('redesign_prompt', existing_type=sa.String(), nullable=True)
        batch_op.alter_column('model_used', existing_type=sa.String(), nullable=True)

    # 3. Variations table additions & nullable seed
    op.add_column('variations', sa.Column('thumb_path', sa.String(), nullable=True))
    op.add_column('variations', sa.Column('medium_path', sa.String(), nullable=True))
    op.add_column('variations', sa.Column('width', sa.Integer(), nullable=True))
    op.add_column('variations', sa.Column('height', sa.Integer(), nullable=True))

    with op.batch_alter_table('variations') as batch_op:
        batch_op.alter_column('seed', existing_type=sa.BigInteger(), nullable=True)

    # 4. User API keys additions
    op.add_column('user_api_keys', sa.Column('text_ok', sa.Boolean(), nullable=True))
    op.add_column('user_api_keys', sa.Column('image_ok', sa.Boolean(), nullable=True))
    op.add_column('user_api_keys', sa.Column('tested_at', sa.DateTime(timezone=True), nullable=True))

    # 5. Usage daily table
    op.create_table(
        'usage_daily',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('day', sa.String(), nullable=False),
        sa.Column('count', sa.Integer(), server_default='0', nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'day', name='uq_usage_daily_user_day'),
    )
    op.create_index(op.f('ix_usage_daily_user_id'), 'usage_daily', ['user_id'], unique=False)

    # 6. Backfill root_id idempotently in batches
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, parent_generation_id FROM generations")).fetchall()
    parent_map = {r[0]: r[1] for r in rows}

    def find_root(gid: int) -> int:
        seen = set()
        curr = gid
        while parent_map.get(curr) is not None and curr not in seen:
            seen.add(curr)
            curr = parent_map[curr]
        return curr

    batch = [{"gid": gid, "rid": find_root(gid)} for gid in parent_map]
    for i in range(0, len(batch), 200):
        chunk = batch[i:i + 200]
        conn.execute(
            sa.text("UPDATE generations SET root_id = :rid WHERE id = :gid AND root_id IS NULL"),
            chunk,
        )


def downgrade() -> None:
    """Downgrade Part 2 schema foundation."""
    op.drop_index(op.f('ix_usage_daily_user_id'), table_name='usage_daily')
    op.drop_table('usage_daily')

    op.drop_column('user_api_keys', 'tested_at')
    op.drop_column('user_api_keys', 'image_ok')
    op.drop_column('user_api_keys', 'text_ok')

    with op.batch_alter_table('variations') as batch_op:
        batch_op.alter_column('seed', existing_type=sa.BigInteger(), nullable=False)
    op.drop_column('variations', 'height')
    op.drop_column('variations', 'width')
    op.drop_column('variations', 'medium_path')
    op.drop_column('variations', 'thumb_path')

    with op.batch_alter_table('generations') as batch_op:
        batch_op.alter_column('model_used', existing_type=sa.String(), nullable=False)
        batch_op.alter_column('redesign_prompt', existing_type=sa.String(), nullable=False)

    op.drop_column('generations', 'shared_at')
    op.drop_index('uq_generations_share_token', table_name='generations')
    op.drop_column('generations', 'share_token')
    op.drop_column('generations', 'take')
    op.drop_column('generations', 'structure_score')
    op.drop_column('generations', 'error_detail')
    op.drop_column('generations', 'error_message')
    op.drop_column('generations', 'error_code')
    op.drop_column('generations', 'stage_started_at')
    op.drop_column('generations', 'stage')
    op.drop_column('generations', 'prompt_report_json')
    op.drop_column('generations', 'prompt_text')
    op.drop_column('generations', 'design_json')
    op.drop_column('generations', 'scan_json')
    op.drop_column('generations', 'options_json')
    op.drop_column('generations', 'change_summary')
    op.drop_column('generations', 'original_height')
    op.drop_column('generations', 'original_width')
    op.drop_column('generations', 'notes')
    op.drop_column('generations', 'favorite')
    op.drop_column('generations', 'title')
    op.drop_index(op.f('ix_generations_root_id'), table_name='generations')
    op.drop_column('generations', 'root_id')

    op.drop_column('users', 'has_seen_tour')
    op.drop_column('users', 'units')
    op.drop_column('users', 'currency')
    op.drop_column('users', 'preferences_json')
