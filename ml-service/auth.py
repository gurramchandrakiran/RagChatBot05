from __future__ import annotations

from functools import wraps
from typing import Any, Callable

import jwt
from flask import g, jsonify, request

from database import collections
from security import ACCESS_COOKIE, decode_access_token, parse_object_id, require_csrf


def _error(message: str, status: int):
    return jsonify({"error": message}), status


def _load_current_user() -> dict[str, Any] | None:
    token = request.cookies.get(ACCESS_COOKIE)
    if not token:
        return None
    try:
        payload = decode_access_token(token)
        user_id = parse_object_id(payload["sub"])
    except (ValueError, jwt.InvalidTokenError, RuntimeError):
        return None
    user = collections()["users"].find_one({"_id": user_id})
    if not user or not user.get("is_active") or user.get("status") != "APPROVED":
        return None
    return user


def authenticated(require_csrf_for_state_change: bool = True):
    def decorator(function: Callable):
        @wraps(function)
        def wrapped(*args, **kwargs):
            user = _load_current_user()
            if not user:
                return _error("Authentication required.", 401)
            if require_csrf_for_state_change and request.method in {"POST", "PUT", "PATCH", "DELETE"}:
                try:
                    require_csrf()
                except PermissionError as exc:
                    return _error(str(exc), 403)
            g.current_user = user
            g.current_user_id = user["_id"]
            return function(*args, **kwargs)

        return wrapped
    return decorator
