import importlib
import os
import sys

import mongomock
import pytest


class FakeEmbeddings:
    def __init__(self, model_name=None):
        self.model_name = model_name

    def embed_documents(self, texts):
        return [[0.0, 1.0] for _ in texts]

    def embed_query(self, text):
        return [0.0, 1.0]


class FakeWhisper:
    def transcribe(self, *args, **kwargs):
        return {"segments": [], "text": ""}


@pytest.fixture()
def service(monkeypatch):
    os.environ["GROQ_API_KEY"] = "test-key"
    os.environ["ACCESS_TOKEN_SECRET"] = "a" * 48
    os.environ["REFRESH_TOKEN_SECRET"] = "b" * 48
    os.environ["MONGODB_URI"] = "mongodb://test"
    os.environ["MONGODB_DATABASE"] = "rag_auth_tests"

    import whisper
    import langchain_community.embeddings as embeddings_module
    import database

    monkeypatch.setattr(whisper, "load_model", lambda _: FakeWhisper())
    monkeypatch.setattr(embeddings_module, "HuggingFaceEmbeddings", FakeEmbeddings)
    mongo_client = mongomock.MongoClient()
    database.get_client.cache_clear()
    monkeypatch.setattr(database, "get_client", lambda: mongo_client)

    sys.modules.pop("app", None)
    service_module = importlib.import_module("app")
    service_module.groq_client = None
    service_module.app.config.update(TESTING=True)
    return service_module


def csrf(client):
    response = client.get("/api/auth/csrf")
    assert response.status_code == 200
    return response.get_json()["csrf_token"]


def test_registration_and_login_without_approval(service):
    client = service.app.test_client()
    token = csrf(client)
    response = client.post(
        "/api/auth/register",
        json={
            "full_name": "Test User",
            "email": "test@example.com",
            "password": "StrongPassword!123",
            "confirm_password": "StrongPassword!123",
        },
        headers={"X-CSRF-Token": token},
    )
    assert response.status_code == 201
    assert response.get_json()["message"] == "Registration successful! You can now sign in."

    token = csrf(client)
    login = client.post(
        "/api/auth/login",
        json={"email": "test@example.com", "password": "StrongPassword!123"},
        headers={"X-CSRF-Token": token},
    )
    assert login.status_code == 200


def test_admin_routes_removed(service):
    client = service.app.test_client()
    response = client.get("/api/admin/dashboard")
    assert response.status_code == 404
