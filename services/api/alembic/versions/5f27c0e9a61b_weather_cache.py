"""add persistent weather response cache

Revision ID: 5f27c0e9a61b
Revises: e99438373e02
Create Date: 2026-12-25 19:49:00.000000
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "5f27c0e9a61b"
down_revision: Union[str, Sequence[str], None] = "e99438373e02"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "weather_cache",
        sa.Column("cache_key", sa.Text(), nullable=False),
        sa.Column(
            "weather_data",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("cache_key"),
    )


def downgrade() -> None:
    op.drop_table("weather_cache")
