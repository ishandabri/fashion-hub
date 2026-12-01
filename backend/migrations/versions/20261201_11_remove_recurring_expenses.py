"""Remove the unused recurring-expense feature and its tables."""

from alembic import op
import sqlalchemy as sa


revision = "20261201_11_remove_recurring_expenses"
down_revision = "20261130_10_push_reminders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "recurring_expense_versions" in tables:
        count = bind.execute(sa.text("SELECT COUNT(*) FROM recurring_expense_versions")).scalar_one()
        if count:
            raise RuntimeError("Cannot remove recurring-expense tables while recurring-expense versions exist")
    if "recurring_expenses" in tables:
        count = bind.execute(sa.text("SELECT COUNT(*) FROM recurring_expenses")).scalar_one()
        if count:
            raise RuntimeError("Cannot remove recurring-expense tables while recurring expenses exist")
    if "recurring_expense_versions" in tables:
        op.drop_table("recurring_expense_versions")
    if "recurring_expenses" in tables:
        op.drop_table("recurring_expenses")


def downgrade() -> None:
    pass
