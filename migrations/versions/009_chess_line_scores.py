"""Queue and cache evaluations for saved engine lines."""
from alembic import op

revision = "009_chess_line_scores"
down_revision = "008_chess_tutor"
branch_labels = None
depends_on = None


def upgrade():
    from app.services.chess.models import ChessLineScore

    ChessLineScore.__table__.create(op.get_bind())


def downgrade():
    op.drop_table("chess_line_scores")
