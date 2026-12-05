"""Register the color library in the main menu."""
from alembic import op

revision = "011_color_library"
down_revision = "006_sport_workspace"
branch_labels = ("colors",)
depends_on = None


def upgrade():
    op.execute("""
        INSERT INTO services (name, slug, route, icon, description, is_active, "order", created_at)
        SELECT 'Библиотека цвета', 'colors', '/colors', '🎨', '348 цветовых комбинаций Сандзо Вады',
               1, COALESCE((SELECT MAX("order") FROM services), 0) + 1, CURRENT_TIMESTAMP
        WHERE NOT EXISTS (SELECT 1 FROM services WHERE slug = 'colors')
    """)


def downgrade():
    op.execute("DELETE FROM user_service_access WHERE service_id IN (SELECT id FROM services WHERE slug = 'colors')")
    op.execute("DELETE FROM services WHERE slug = 'colors'")
