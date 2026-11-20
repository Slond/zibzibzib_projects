"""Coaching invitations and reviews of individual workouts."""
from alembic import op

revision = "007_sport_coaching"
down_revision = "006_sport_workspace"
branch_labels = None
depends_on = None


def upgrade():
    from app.database import SportCoachLink, SportCoachReview

    connection = op.get_bind()
    SportCoachLink.__table__.create(connection, checkfirst=True)
    SportCoachReview.__table__.create(connection, checkfirst=True)


def downgrade():
    raise RuntimeError("Restore a database backup to preserve coaching history on rollback")
