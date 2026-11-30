"""Password hashing, JWT session tokens and session cookies."""
import time
from datetime import datetime, timezone

import jwt
from fastapi import Response
from pwdlib import PasswordHash

from app.config import get_settings

_hasher = PasswordHash.recommended()  # Argon2id


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password, password_hash)
    except Exception:
        return False


# Used to keep login timing similar for unknown emails.
DUMMY_HASH = hash_password("not-a-real-password")


def password_version(password_changed_at: datetime) -> str:
    """UTC microsecond timestamp used to invalidate older sessions on password change."""
    dt = password_changed_at if password_changed_at.tzinfo else password_changed_at.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat(timespec="microseconds")


def create_session_token(user_id: int, password_changed_at: datetime) -> str:
    s = get_settings()
    now = int(time.time())
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": now + s.access_token_minutes * 60,
        "pca": password_version(password_changed_at),
    }
    return jwt.encode(payload, s.secret_key, algorithm="HS256")


def decode_session_token(token: str) -> dict | None:
    s = get_settings()
    try:
        return jwt.decode(token, s.secret_key, algorithms=["HS256"], options={"require": ["exp", "sub"]})
    except jwt.PyJWTError:
        return None


def set_session_cookie(response: Response, token: str) -> None:
    s = get_settings()
    response.set_cookie(
        s.cookie_name,
        token,
        max_age=s.access_token_minutes * 60,
        httponly=True,  # never readable from JS -> not exposed to XSS, not in localStorage
        secure=s.cookie_secure,
        samesite=s.cookie_samesite,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(s.cookie_name, path="/", secure=s.cookie_secure, samesite=s.cookie_samesite)
