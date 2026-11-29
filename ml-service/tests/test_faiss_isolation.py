from __future__ import annotations

from pathlib import Path

import pytest

from faiss_manager import UserFaissManager


def make_manager(tmp_path: Path) -> UserFaissManager:
    manager = object.__new__(UserFaissManager)
    manager.root = tmp_path.resolve()
    return manager


def test_index_path_is_contained_and_uses_server_side_identifier(tmp_path):
    manager = make_manager(tmp_path)
    user_id = "507f1f77bcf86cd799439011"

    assert manager._user_dir(user_id) == (tmp_path / user_id).resolve()

    with pytest.raises(ValueError):
        manager._user_dir("../outside")

    with pytest.raises(ValueError):
        manager._user_dir("user-id")
