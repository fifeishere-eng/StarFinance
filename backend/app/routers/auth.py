"""Authentication, profile and business settings."""
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select

from app.deps import CurrentBusiness, CurrentUser, DbSession
from app.errors import AppError
from app.models import User
from app.schemas import (
    BusinessOut,
    BusinessUpdate,
    ChangePasswordIn,
    LoginIn,
    ProfileUpdate,
    UserOut,
)
from app.security import (
    DUMMY_HASH,
    clear_session_cookie,
    create_session_token,
    hash_password,
    set_session_cookie,
    verify_password,
)
from app.services.audit import log_audit

router = APIRouter(tags=["auth"])

# Simple in-process brute-force throttle (per client IP + email). Adequate for a
# single-instance, single-owner deployment; use a shared store if you scale out.
_MAX_FAILURES, _WINDOW_SECONDS = 5, 15 * 60
_failures: dict[str, deque[float]] = defaultdict(deque)


def reset_login_throttle() -> None:
    _failures.clear()


def _throttle_key(request: Request, email: str) -> str:
    host = request.client.host if request.client else "unknown"
    return f"{host}|{email.lower()}"


@router.post("/auth/login", response_model=UserOut)
def login(data: LoginIn, request: Request, response: Response, db: DbSession):
    key = _throttle_key(request, data.email)
    now = time.time()
    attempts = _failures[key]
    while attempts and now - attempts[0] > _WINDOW_SECONDS:
        attempts.popleft()
    if len(attempts) >= _MAX_FAILURES:
        raise AppError(429, "too_many_attempts", "Too many failed sign-in attempts. Please try again in a few minutes.")

    user = db.scalar(select(User).where(func.lower(User.email) == data.email.lower()))
    ok = verify_password(data.password, user.password_hash if user else DUMMY_HASH)
    if not user or not ok or not user.is_active:
        attempts.append(now)
        raise AppError(401, "invalid_credentials", "Incorrect email or password.")
    attempts.clear()
    set_session_cookie(response, create_session_token(user.id, user.password_changed_at))
    return user


@router.post("/auth/logout")
def logout(response: Response):
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser):
    return user


@router.patch("/auth/me", response_model=UserOut)
def update_me(data: ProfileUpdate, user: CurrentUser, db: DbSession):
    fields = data.model_dump(exclude_unset=True)
    if fields.get("name") is not None:
        user.name = fields["name"]
    if fields.get("daily_reminder_enabled") is not None:
        user.daily_reminder_enabled = fields["daily_reminder_enabled"]
    db.commit()
    return user


@router.post("/auth/change-password")
def change_password(data: ChangePasswordIn, user: CurrentUser, db: DbSession, response: Response):
    if not verify_password(data.current_password, user.password_hash):
        raise AppError(422, "wrong_password", "Your current password is incorrect.")
    user.password_hash = hash_password(data.new_password)
    now = datetime.now(timezone.utc)
    if user.password_changed_at is not None:
        prev = (
            user.password_changed_at
            if user.password_changed_at.tzinfo
            else user.password_changed_at.replace(tzinfo=timezone.utc)
        )
        if now <= prev:
            now = prev + timedelta(microseconds=1)
    user.password_changed_at = now
    log_audit(db, user, user.business_id, "user", user.id, "change_password")
    db.commit()
    db.refresh(user)
    # Old sessions (other devices) stop working; keep this one signed in.
    set_session_cookie(response, create_session_token(user.id, user.password_changed_at))
    return {"ok": True}


@router.get("/business", response_model=BusinessOut)
def get_business(business: CurrentBusiness):
    return business


@router.patch("/business", response_model=BusinessOut)
def update_business(data: BusinessUpdate, user: CurrentUser, business: CurrentBusiness, db: DbSession):
    before = {"name": business.name, "address": business.address, "logo_url": business.logo_url,
              "opening_date": business.opening_date}
    for field, value in data.model_dump(exclude_unset=True).items():
        if field == "name" and value is None:
            continue
        setattr(business, field, value)
    after = {"name": business.name, "address": business.address, "logo_url": business.logo_url,
             "opening_date": business.opening_date}
    if before != after:
        log_audit(db, user, business.id, "business", business.id, "update", before, after)
    db.commit()
    return business
