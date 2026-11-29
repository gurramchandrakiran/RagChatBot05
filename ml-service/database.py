from __future__ import annotations

import os
from datetime import datetime, timezone
from functools import lru_cache
from typing import Any

from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, MongoClient

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"), override=True)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


@lru_cache(maxsize=1)
def get_client() -> MongoClient:
    uri = os.getenv("MONGODB_URI", "").strip()
    if not uri:
        raise RuntimeError("MONGODB_URI is not configured.")
    return MongoClient(uri, serverSelectionTimeoutMS=5000)


def check_connection() -> None:
    get_client().admin.command("ping")


def get_database():
    name = os.getenv("MONGODB_DATABASE", "rag_chatbot").strip()
    return get_client()[name]


def collections() -> dict[str, Any]:
    database = get_database()
    return {
        "users": database["users"],
        "sessions": database["sessions"],
        "documents": database["documents"],
        "processing_jobs": database["processing_jobs"],
        "audit_logs": database["audit_logs"],
        "password_reset_tokens": database["password_reset_tokens"],
    }


def ensure_indexes() -> None:
    cols = collections()
    cols["users"].create_index("email_normalized", unique=True, name="users_email_unique")
    cols["users"].create_index([("status", ASCENDING), ("created_at", DESCENDING)])

    cols["users"].update_many(
        {"status": {"$in": ["PENDING", "REJECTED"]}},
        {"$set": {"role": "USER", "status": "APPROVED", "is_active": True, "updated_at": utc_now()}},
    )
    cols["users"].update_many(
        {"role": "ADMIN"},
        {"$set": {"role": "USER", "status": "APPROVED", "is_active": True, "updated_at": utc_now()}},
    )

    cols["sessions"].create_index("refresh_token_hash", unique=True)
    cols["sessions"].create_index([("user_id", ASCENDING), ("revoked_at", ASCENDING)])
    cols["sessions"].create_index("expires_at", expireAfterSeconds=0)

    cols["documents"].create_index([("user_id", ASCENDING), ("uploaded_at", DESCENDING)])
    cols["documents"].create_index([("user_id", ASCENDING), ("processing_status", ASCENDING)])

    cols["processing_jobs"].create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    cols["processing_jobs"].create_index([("user_id", ASCENDING), ("status", ASCENDING)])
    cols["processing_jobs"].create_index("document_id")

    cols["audit_logs"].create_index([("actor_id", ASCENDING), ("timestamp", DESCENDING)])
    cols["audit_logs"].create_index([("target_user_id", ASCENDING), ("timestamp", DESCENDING)])
    cols["audit_logs"].create_index([("action", ASCENDING), ("timestamp", DESCENDING)])

    cols["password_reset_tokens"].create_index("token_hash", unique=True)
    cols["password_reset_tokens"].create_index("expires_at", expireAfterSeconds=0)


def close_client() -> None:
    get_client.cache_clear()
