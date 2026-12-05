"""Cache Stockfish analysis for on-demand opening positions."""
from alembic import op

revision = "010_chess_opening_analysis"
down_revision = "009_chess_line_scores"
branch_labels = None
depends_on = None


def upgrade():
    from app.services.chess.models import ChessOpeningAnalysis

    ChessOpeningAnalysis.__table__.create(op.get_bind())


def downgrade():
    op.drop_table("chess_opening_analysis")
