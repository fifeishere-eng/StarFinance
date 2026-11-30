"""Request dependencies: DB session, authenticated user, business scoping, CSRF guard."""
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.errors import AppError
from app.models import Business, User
from app.security import decode_session_token, password_version

CSRF_HEADER = "x-requested-with"
CSRF_VALUE = "StarFinance"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

DbSession = Annotated[Session, Depends(get_db)]


def get_current_user(request: Request, db: DbSession) -> User:
    settings = get_settings()
    token = request.cookies.get(settings.cookie_name)
    if not token:
        raise AppError(401, "unauthorized", "Please sign in to continue.")
    payload = decode_session_token(token)
    if not payload:
        raise AppError(401, "unauthorized", "Your session has expired. Please sign in again.")
    user = db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        raise AppError(401, "unauthorized", "Please sign in to continue.")
    if payload.get("pca") != password_version(user.password_changed_at):
        raise AppError(401, "unauthorized", "Your password was changed. Please sign in again.")
    # CSRF defence for cookie auth: state-changing requests must carry a custom header,
    # which cross-site forms cannot set and cross-origin fetches need CORS pre-flight for.
    if request.method not in SAFE_METHODS and request.headers.get(CSRF_HEADER) != CSRF_VALUE:
        raise AppError(403, "csrf_failed", "Missing request verification header.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_business(user: CurrentUser, db: DbSession) -> Business:
    business = db.get(Business, user.business_id)
    if business is None:  # pragma: no cover - FK guarantees this
        raise AppError(401, "unauthorized", "Business not found.")
    return business


CurrentBusiness = Annotated[Business, Depends(get_business)]
