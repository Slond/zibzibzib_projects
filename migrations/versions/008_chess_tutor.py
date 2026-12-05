"""Private chess profiles and archived games."""
import sqlalchemy as sa
from alembic import op

revision = "008_chess_tutor"
down_revision = "006_sport_workspace"
branch_labels = ("chess",)
depends_on = None


def upgrade():
    from app.services.chess.models import ChessGame, ChessProfile

    connection = op.get_bind()
    ChessProfile.__table__.create(connection, checkfirst=True)
    ChessGame.__table__.create(connection, checkfirst=True)
    op.execute(sa.text(
        "INSERT INTO services (name, slug, route, icon, description, is_active, \"order\", created_at) "
        "SELECT 'Шахматный тьютор', 'chess', '/chess', '♞', "
        "'История партий и персональные тренировки', 1, COALESCE(MAX(\"order\"), 0) + 1, CURRENT_TIMESTAMP "
        "FROM services HAVING NOT EXISTS (SELECT 1 FROM services WHERE slug = 'chess')"
    ))


def downgrade():
    op.execute("DELETE FROM user_service_access WHERE service_id IN (SELECT id FROM services WHERE slug = 'chess')")
    op.execute("DELETE FROM services WHERE slug = 'chess'")
    op.drop_table("chess_games")
    op.drop_table("chess_profiles")
