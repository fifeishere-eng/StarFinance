"""Audit logging for financial and catalogue changes."""
from decimal import Decimal
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

from app.models import AuditLog, User

_JSON_ENCODERS = {Decimal: str}


def log_audit(
    db: Session,
    user: User | None,
    business_id: int,
    entity_type: str,
    entity_id: int,
    action: str,
    previous: Any = None,
    new: Any = None,
    reason: str | None = None,
) -> AuditLog:
    entry = AuditLog(
        business_id=business_id,
        user_id=user.id if user else None,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        previous_value=jsonable_encoder(previous, custom_encoder=_JSON_ENCODERS) if previous is not None else None,
        new_value=jsonable_encoder(new, custom_encoder=_JSON_ENCODERS) if new is not None else None,
        reason=reason,
    )
    db.add(entry)
    return entry
