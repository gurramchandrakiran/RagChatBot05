from __future__ import annotations

import pytest

from security import (
    hash_password,
    normalize_email,
    parse_object_id,
    validate_email,
    validate_password,
    verify_password,
)


def test_argon2id_password_hash_round_trip():
    password = "StrongPassword!123"
    password_hash = hash_password(password)

    assert password_hash.startswith("$argon2id$")
    assert password_hash != password
    assert verify_password(password_hash, password)
    assert not verify_password(password_hash, "WrongPassword!123")


@pytest.mark.parametrize(
    "password",
    ["short", "alllowercase123!", "ALLUPPERCASE123!", "NoSpecialCharacter123"],
)
def test_password_policy_rejects_weak_passwords(password):
    with pytest.raises(ValueError):
        validate_password(password)


def test_email_is_normalized_and_validated():
    assert normalize_email("  User@Example.COM ") == "user@example.com"
    assert validate_email("User@Example.com") == "user@example.com"

    with pytest.raises(ValueError):
        validate_email("not-an-email")


def test_object_id_parser_rejects_path_like_input():
    parsed = parse_object_id("507f1f77bcf86cd799439011")
    assert str(parsed) == "507f1f77bcf86cd799439011"

    with pytest.raises(ValueError):
        parse_object_id("../507f1f77bcf86cd799439011")
