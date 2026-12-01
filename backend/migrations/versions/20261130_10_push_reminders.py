"""Add push subscriptions and reminder delivery idempotency."""
from alembic import op
import sqlalchemy as sa
revision = "20261130_10_push_reminders"
down_revision = "20261130_09_inventory_code_normalization"
branch_labels = None
depends_on = None
def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "push_subscriptions" not in tables:
        op.create_table("push_subscriptions", sa.Column("id", sa.Uuid(), primary_key=True), sa.Column("endpoint", sa.String(2048), nullable=False, unique=True), sa.Column("p256dh", sa.String(255), nullable=False), sa.Column("auth", sa.String(255), nullable=False), sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False), sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False), sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False))
    inspector = sa.inspect(bind)
    if "ix_push_subscriptions_user_id" not in {index["name"] for index in inspector.get_indexes("push_subscriptions")}:
        op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])
    if "reminder_deliveries" not in set(inspector.get_table_names()):
        op.create_table("reminder_deliveries", sa.Column("id", sa.Uuid(), primary_key=True), sa.Column("subscription_id", sa.Uuid(), sa.ForeignKey("push_subscriptions.id"), nullable=False), sa.Column("reminder_key", sa.String(80), nullable=False), sa.Column("sent_at", sa.DateTime(), server_default=sa.func.now(), nullable=False), sa.UniqueConstraint("subscription_id", "reminder_key", name="uq_reminder_delivery"))
    inspector = sa.inspect(bind)
    if "ix_reminder_deliveries_subscription_id" not in {index["name"] for index in inspector.get_indexes("reminder_deliveries")}:
        op.create_index("ix_reminder_deliveries_subscription_id", "reminder_deliveries", ["subscription_id"])
def downgrade() -> None:
    # This migration may reuse tables created by the baseline schema.
    pass
