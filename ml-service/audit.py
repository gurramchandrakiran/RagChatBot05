from __future__ import annotations

from typing import Any

from bson import ObjectId

from database import collections, utc_now


def write_audit(
    action: str,
    actor_id: ObjectId | None = None,
    target_user_id: ObjectId | None = None,
    safe_metadata: dict[str, Any] | None = None,
) -> None:
    collections()["audit_logs"].insert_one(
        {
            "actor_id": actor_id,
            "action": action,
            "target_user_id": target_user_id,
            "timestamp": utc_now(),
            "safe_metadata": safe_metadata or {},
        }
    )
