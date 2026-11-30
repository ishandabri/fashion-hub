from datetime import date, datetime
import ipaddress
import re
import socket
from typing import Literal
from uuid import UUID
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_SAFE_PAISE = 9_007_199_254_740_991


def normalize_item_code(value: str) -> str:
    """Remove speech/paste whitespace while preserving the entered casing."""
    if not isinstance(value, str):
        raise ValueError("Item code is required")
    normalized = re.sub(r"\s+", "", value)
    if not normalized:
        raise ValueError("Item code is required")
    return normalized


class ClientEvent(BaseModel):
    event_type: Literal[
        "PWA_REGISTRATION_FAILED",
        "PWA_UPDATE_CHECK_FAILED",
        "PWA_ACTIVATION_FAILED",
    ]
    frontend_version: str = Field(min_length=1, max_length=40)
    frontend_revision: str = Field(min_length=1, max_length=80)
    message: str = Field(min_length=1, max_length=240)

class PushSubscriptionCreate(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)
    p256dh: str = Field(min_length=1, max_length=255)
    auth: str = Field(min_length=1, max_length=255)

    @field_validator("endpoint")
    @classmethod
    def validate_endpoint(cls, value: str) -> str:
        parsed = urlparse(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Push endpoint must be an HTTPS URL")
        host = parsed.hostname.casefold().rstrip(".")
        if host in {"localhost", "localhost.localdomain"} or host.endswith(".local"):
            raise ValueError("Push endpoint host is not allowed")
        allowed_hosts = ("fcm.googleapis.com", "push.services.mozilla.com", "notify.windows.com", "push.apple.com", "web.push.apple.com")
        if not any(host == allowed or host.endswith(f".{allowed}") for allowed in allowed_hosts):
            raise ValueError("Push endpoint host is not allowed")
        try:
            addresses = {item[4][0] for item in socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)}
            if any(not ipaddress.ip_address(address).is_global for address in addresses):
                raise ValueError("Push endpoint host is not allowed")
        except (OSError, ValueError) as error:
            raise ValueError("Push endpoint host is not allowed") from error
        return value


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=255)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    username: str
    must_change_password: bool


class DailySaleCreate(BaseModel):
    sale_date: date
    amount_paise: int = Field(ge=0, le=MAX_SAFE_PAISE)
    expected_version: int | None = Field(default=None, ge=1)


class DailySaleResponse(DailySaleCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    version: int
    deleted_at: datetime | None = None


class InventoryCreate(BaseModel):
    item_code: str = Field(min_length=1, max_length=120)
    purchase_date: date
    purchase_price_paise: int = Field(gt=0, le=MAX_SAFE_PAISE)
    @field_validator("item_code", mode="before")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        return normalize_item_code(value)


class InventoryUpdate(InventoryCreate):
    expected_version: int = Field(ge=1)
    confirm_historical_correction: bool = False


class InventoryResponse(InventoryCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    current_status: str
    version: int
    created_at: datetime
    archived_at: datetime | None = None
    age_days: int | None = None


class InventoryPage(BaseModel):
    items: list[InventoryResponse]
    next_cursor: str | None = None
    has_more: bool


class InventoryHistoryEntry(BaseModel):
    event_type: str
    event_date: date
    recorded_at: datetime
    purchase_date: date | None = None
    purchase_price_paise: int | None = None
    previous_purchase_date: date | None = None
    previous_purchase_price_paise: int | None = None


class InventoryHistoryResponse(BaseModel):
    item_id: UUID
    entries: list[InventoryHistoryEntry]


class SellRequest(BaseModel):
    sold_date: date
    expected_version: int | None = Field(default=None, ge=1)


class ReturnRequest(BaseModel):
    return_date: date
    reason: str | None = None
    expected_version: int | None = Field(default=None, ge=1)


class ReverseSaleRequest(BaseModel):
    reversal_date: date
    reason: str = Field(min_length=1, max_length=500)
    expected_version: int | None = Field(default=None, ge=1)


class DashboardResponse(BaseModel):
    month: str
    sales_paise: int
    purchases_paise: int
    cogs_paise: int
    gross_profit_paise: int
    gross_margin_percentage: float | None
    recurring_expenses_paise: int
    other_expenses_paise: int
    net_operating_profit_paise: int
    operating_margin_percentage: float | None
    closing_inventory_paise: int
    unsold_item_count: int
    provisional: bool
    trend: list[dict] = []
    comparisons: dict = {}
    expense_breakdown: list[dict] = []
    ageing_buckets: list[dict] = []
    reconciliation: dict = {}


class RecurringExpenseCreate(BaseModel):
    expense_name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="Miscellaneous", min_length=1, max_length=100)
    amount_paise: int = Field(ge=0, le=MAX_SAFE_PAISE)
    effective_start_month: date
    effective_end_month: date | None = None

    @model_validator(mode="after")
    def validate_effective_months(self):
        if self.effective_start_month.day != 1:
            raise ValueError("Effective start month must be the first day of a month")
        if self.effective_end_month and self.effective_end_month.day != 1:
            raise ValueError("Effective end month must be the first day of a month")
        if self.effective_end_month and self.effective_end_month < self.effective_start_month:
            raise ValueError("End month cannot precede start month")
        return self


class RecurringExpensePause(BaseModel):
    pause_from_month: date

    @field_validator("pause_from_month")
    @classmethod
    def validate_pause_month(cls, value: date) -> date:
        if value.day != 1:
            raise ValueError("Pause month must be the first day of a month")
        return value


class RecurringExpenseResponse(RecurringExpenseCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    is_active: bool
    paused_from_month: date | None = None
    resumed_from_month: date | None = None


class OtherExpenseCreate(BaseModel):
    expense_date: date
    category: str = Field(default="Miscellaneous", min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=255)
    amount_paise: int = Field(ge=0, le=MAX_SAFE_PAISE)

class OtherExpenseUpdate(OtherExpenseCreate):
    expected_version: int = Field(ge=1)


class OtherExpenseResponse(OtherExpenseCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    version: int
    deleted_at: datetime | None = None


class AuditHistoryEntry(BaseModel):
    action: str
    recorded_at: datetime
    old_values: dict = {}
    new_values: dict = {}


class AuditHistoryResponse(BaseModel):
    entity_id: UUID
    entries: list[AuditHistoryEntry]

