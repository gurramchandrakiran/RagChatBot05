from __future__ import annotations

import hashlib
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from bson import ObjectId
from flask import Response, current_app, request

password_hasher = PasswordHasher()
ACCESS_COOKIE = "rag_access"
REFRESH_COOKIE = "rag_refresh"
CSRF_COOKIE = os.getenv("CSRF_COOKIE_NAME", "rag_csrf")

ROLES = {"USER"}
STATUSES = {"APPROVED", "SUSPENDED"}


def normalize_email(value: Any) -> str:
    return str(value or "").strip().casefold()


def validate_email(value: Any) -> str:
    email = normalize_email(value)
    if not email or len(email) > 254 or email.count("@") != 1:
        raise ValueError("A valid email address is required.")
    local, domain = email.rsplit("@", 1)
    if not local or not domain:
        raise ValueError("A valid email address is required.")
    if local.startswith(".") or local.endswith(".") or ".." in local or domain.startswith(".") or domain.endswith(".") or ".." in domain:
        raise ValueError("A valid email address is required.")
    if any(part in {"", "-"} for part in domain.split(".")):
        raise ValueError("A valid email address is required.")
    if not all(re.fullmatch(r"[A-Za-z0-9-]+", part) for part in domain.split(".")):
        raise ValueError("A valid email address is required.")
    if not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+", local):
        raise ValueError("A valid email address is required.")
    return email


def validate_password(password: Any) -> str:
    value = str(password or "")
    if len(value) < 12 or len(value) > 256:
        raise ValueError("Password must be between 12 and 256 characters.")
    if not any(char.islower() for char in value):
        raise ValueError("Password must contain a lowercase letter.")
    if not any(char.isupper() for char in value):
        raise ValueError("Password must contain an uppercase letter.")
    if not any(char.isdigit() for char in value):
        raise ValueError("Password must contain a number.")
    if not any(not char.isalnum() for char in value):
        raise ValueError("Password must contain a special character.")
    return value


def hash_password(password: str) -> str:
    return password_hasher.hash(validate_password(password))


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return password_hasher.verify(password_hash, str(password or ""))
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def _secret(name: str) -> str:
    value = current_app.config.get(name) or os.getenv(name, "")
    if not value:
        raise RuntimeError(f"{name} is not configured.")
    return value


def _now() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(user_id: str, role: str) -> str:
    now = _now()
    expires = now + timedelta(minutes=int(os.getenv("ACCESS_TOKEN_MINUTES", "10")))
    return jwt.encode(
        {"sub": user_id, "role": role, "type": "access", "iat": now, "exp": expires},
        _secret("ACCESS_TOKEN_SECRET"),
        algorithm="HS256",
    )


def create_refresh_token(user_id: str, session_id: str) -> str:
    now = _now()
    expires = now + timedelta(days=int(os.getenv("REFRESH_TOKEN_DAYS", "30")))
    return jwt.encode(
        {"sub": user_id, "sid": session_id, "type": "refresh", "iat": now, "exp": expires},
        _secret("REFRESH_TOKEN_SECRET"),
        algorithm="HS256",
    )


def decode_access_token(token: str) -> dict[str, Any]:
    payload = jwt.decode(token, _secret("ACCESS_TOKEN_SECRET"), algorithms=["HS256"])
    if payload.get("type") != "access" or not payload.get("sub"):
        raise jwt.InvalidTokenError("Invalid access token.")
    return payload


def decode_refresh_token(token: str) -> dict[str, Any]:
    payload = jwt.decode(token, _secret("REFRESH_TOKEN_SECRET"), algorithms=["HS256"])
    if payload.get("type") != "refresh" or not payload.get("sub") or not payload.get("sid"):
        raise jwt.InvalidTokenError("Invalid refresh token.")
    return payload


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def parse_object_id(value: Any) -> ObjectId:
    text = str(value or "").strip()
    if not text or len(text) != 24 or any(char in text for char in "/\\.:") or not re.fullmatch(r"[0-9a-fA-F]{24}", text):
        raise ValueError("Invalid identifier.")
    return ObjectId(text)


def set_auth_cookies(response: Response, access_token: str, refresh_token: str, csrf_token: str) -> Response:
    secure = os.getenv("AUTH_COOKIE_SECURE", "false").casefold() == "true"
    samesite = os.getenv("AUTH_COOKIE_SAMESITE", "Lax")
    domain = os.getenv("AUTH_COOKIE_DOMAIN") or None
    response.set_cookie(ACCESS_COOKIE, access_token, httponly=True, secure=secure, samesite=samesite,
                        max_age=int(os.getenv("ACCESS_TOKEN_MINUTES", "10")) * 60, path="/", domain=domain)
    response.set_cookie(REFRESH_COOKIE, refresh_token, httponly=True, secure=secure, samesite=samesite,
                        max_age=int(os.getenv("REFRESH_TOKEN_DAYS", "30")) * 86400, path="/api/auth", domain=domain)
    response.set_cookie(CSRF_COOKIE, csrf_token, httponly=False, secure=secure, samesite=samesite,
                        max_age=int(os.getenv("REFRESH_TOKEN_DAYS", "30")) * 86400, path="/", domain=domain)
    return response


def clear_auth_cookies(response: Response) -> Response:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")
    response.delete_cookie(CSRF_COOKIE, path="/")
    return response


def issue_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def require_csrf() -> None:
    cookie_token = request.cookies.get(CSRF_COOKIE)
    header_token = request.headers.get("X-CSRF-Token")
    if not cookie_token or not header_token or not secrets.compare_digest(cookie_token, header_token):
        raise PermissionError("CSRF validation failed.")
