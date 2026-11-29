from __future__ import annotations

import glob
import ipaddress
import os
import re
import secrets
import subprocess
import tempfile
import threading
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import jwt
from dotenv import load_dotenv
from bson import ObjectId
from flask import Flask, g, jsonify, make_response, request
from flask_cors import CORS
from groq import Groq
from langchain_community.document_loaders import PyPDFLoader
from langchain_community.embeddings import HuggingFaceEmbeddings
from langchain_core.documents import Document
from langchain_text_splitters import CharacterTextSplitter
from PIL import Image
import pytesseract
import yt_dlp
import whisper
from werkzeug.utils import secure_filename

from audit import write_audit
from auth import authenticated
from database import check_connection, collections, ensure_indexes, utc_now
from faiss_manager import UserFaissManager
from security import (
    ACCESS_COOKIE,
    CSRF_COOKIE,
    REFRESH_COOKIE,
    clear_auth_cookies,
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
    hash_password,
    hash_token,
    issue_csrf_token,
    normalize_email,
    parse_object_id,
    set_auth_cookies,
    require_csrf,
    validate_email,
    validate_password,
    verify_password,
)

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env", override=True)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = int(os.getenv("MAX_UPLOAD_BYTES", 500 * 1024 * 1024))
app.config["ACCESS_TOKEN_SECRET"] = os.getenv("ACCESS_TOKEN_SECRET", "")
app.config["REFRESH_TOKEN_SECRET"] = os.getenv("REFRESH_TOKEN_SECRET", "")
allowed_origins = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
CORS(app, origins=allowed_origins, supports_credentials=True)
storage_init_lock = threading.Lock()
storage_initialized = False


@app.after_request
def security_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    return response


@app.before_request
def initialize_storage_for_application_routes():
    global storage_initialized
    if request.path == "/health":
        return None
    if not storage_initialized:
        try:
            with storage_init_lock:
                if not storage_initialized:
                    ensure_indexes()
                    storage_initialized = True
        except Exception:
            return jsonify({"error": "Database is unavailable."}), 503
    return None

GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "").strip()
if not GROQ_API_KEY:
    raise ValueError("GROQ_API_KEY not set. Please set it in the environment.")

groq_client = Groq(api_key=GROQ_API_KEY)
GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "base")
VIDEO_FRAME_INTERVAL = max(1, int(os.getenv("VIDEO_FRAME_INTERVAL_SECONDS", "30")))
MAX_VIDEO_SECONDS = max(1, int(os.getenv("MAX_VIDEO_SECONDS", "3600")))
YTDLP_JS_RUNTIME = os.getenv("YTDLP_JS_RUNTIME", "deno").strip()

index_lock = threading.RLock()
jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.RLock()

print("Loading embeddings...")
embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
faiss_manager = UserFaissManager(embeddings)
print("Loading Whisper...")
whisper_model = whisper.load_model(WHISPER_MODEL)
splitter = CharacterTextSplitter(chunk_size=700, chunk_overlap=100)
print("Ready.")

AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".avi", ".webm"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".webp"}


def new_document(content: str, source_type: str, source_name: str, **metadata: Any) -> Document:
    base = {
        "source_type": source_type,
        "source_name": source_name,
        "modality": source_type,
    }
    base.update({key: value for key, value in metadata.items() if value is not None})
    return Document(page_content=content.strip(), metadata=base)


def add_docs(user_id: str, docs: list[Document]) -> int:
    valid_docs = [doc for doc in docs if doc.page_content.strip()]
    if not valid_docs:
        return 0
    with index_lock:
        return faiss_manager.add_documents(user_id, valid_docs)


def remove_source(user_id: str, source_name: str) -> int:
    with index_lock:
        return faiss_manager.remove_source(user_id, source_name)


def split_document(doc: Document) -> list[Document]:
    chunks = splitter.split_documents([doc])
    for index, chunk in enumerate(chunks):
        chunk.metadata["chunk_id"] = f"{doc.metadata.get('source_name', 'source')}-{index + 1}"
    return chunks


def format_source(metadata: dict[str, Any]) -> str:
    name = metadata.get("source_name", "uploaded source")
    page = metadata.get("page_number")
    start = metadata.get("start_seconds")
    end = metadata.get("end_seconds")
    if page is not None:
        return f"{name}, page {page}"
    if start is not None:
        return f"{name}, {format_timestamp(start)}-{format_timestamp(end or start)}"
    return name


def format_timestamp(seconds: float | int) -> str:
    total = max(0, int(seconds))
    return f"{total // 60:02d}:{total % 60:02d}"


def get_context(user_id: str, question: str, k: int = 6) -> tuple[str, list[str]]:
    with index_lock:
        docs = faiss_manager.search(user_id, question, k=k)
    context_parts = []
    sources = []
    for doc in docs:
        source = format_source(doc.metadata)
        sources.append(source)
        context_parts.append(f"[Source: {source}]\n{doc.page_content}")
    return "\n\n".join(context_parts), list(dict.fromkeys(sources))


def ask_groq(system_prompt: str, question: str) -> str:
    response = groq_client.chat.completions.create(
        model=GROQ_MODEL,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": question},
        ],
        max_tokens=700,
        temperature=0.2,
    )
    return (response.choices[0].message.content or "").strip()


def error_response(message: str, status: int = 500):
    return jsonify({"error": message}), status


def extension(filename: str) -> str:
    return Path(filename or "").suffix.lower()


def run_ffmpeg(args: list[str]) -> None:
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args],
            check=True,
            capture_output=True,
            text=True,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("FFmpeg is required and was not found on PATH.") from exc
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(exc.stderr.strip() or "FFmpeg processing failed.") from exc


def normalize_audio(input_path: str, output_path: str) -> None:
    run_ffmpeg(["-i", input_path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", output_path])


def transcribe_audio(path: str, source_name: str, source_type: str) -> list[Document]:
    result = whisper_model.transcribe(path, fp16=False, verbose=False)
    segments = result.get("segments", [])
    docs: list[Document] = []
    for segment in segments:
        text = re.sub(r"\s+", " ", segment.get("text", "")).strip()
        if text:
            docs.append(
                new_document(
                    text,
                    source_type,
                    source_name,
                    start_seconds=float(segment.get("start", 0)),
                    end_seconds=float(segment.get("end", segment.get("start", 0))),
                )
            )
    if not docs and result.get("text", "").strip():
        docs.append(new_document(result["text"], source_type, source_name))
    return docs


def transcribe_and_index(input_path: str, source_name: str, source_type: str, user_id: str) -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix="rag-audio-") as workdir:
        normalized = str(Path(workdir) / "audio.wav")
        normalize_audio(input_path, normalized)
        transcript_docs = transcribe_audio(normalized, source_name, source_type)
        chunks = [chunk for doc in transcript_docs for chunk in split_document(doc)]
        indexed = add_docs(user_id, chunks)
    if not indexed:
        raise ValueError("No speech was detected in the supplied audio.")
    duration = max((doc.metadata.get("end_seconds", 0) for doc in transcript_docs), default=0)
    return {"chunks": indexed, "characters": sum(len(doc.page_content) for doc in transcript_docs), "duration_seconds": duration}


def extract_video_frames(video_path: str, source_name: str) -> list[Document]:
    docs: list[Document] = []
    with tempfile.TemporaryDirectory(prefix="rag-frames-") as workdir:
        pattern = str(Path(workdir) / "frame-%06d.jpg")
        run_ffmpeg(["-i", video_path, "-vf", f"fps=1/{VIDEO_FRAME_INTERVAL}", "-q:v", "3", pattern])
        for frame_path in sorted(glob.glob(str(Path(workdir) / "frame-*.jpg"))):
            number_match = re.search(r"-(\d+)\.jpg$", frame_path)
            frame_number = int(number_match.group(1)) if number_match else 1
            timestamp = (frame_number - 1) * VIDEO_FRAME_INTERVAL
            text = pytesseract.image_to_string(Image.open(frame_path)).strip()
            if text:
                docs.append(
                    new_document(
                        f"Visual frame at {format_timestamp(timestamp)}:\n{text}",
                        "video-frame",
                        source_name,
                        start_seconds=timestamp,
                        end_seconds=timestamp,
                        frame_number=frame_number,
                    )
                )
    return docs


def process_video(input_path: str, source_name: str, user_id: str) -> dict[str, Any]:
    with tempfile.TemporaryDirectory(prefix="rag-video-") as workdir:
        audio_path = str(Path(workdir) / "audio.wav")
        normalize_audio(input_path, audio_path)
        transcript_docs = transcribe_audio(audio_path, source_name, "video-transcript")
        frame_docs = extract_video_frames(input_path, source_name)
        chunks = [chunk for doc in transcript_docs + frame_docs for chunk in split_document(doc)]
        indexed = add_docs(user_id, chunks)
    if not indexed:
        raise ValueError("No speech or readable text was detected in the supplied video.")
    return {
        "chunks": indexed,
        "characters": sum(len(doc.page_content) for doc in transcript_docs),
        "frames_with_text": len(frame_docs),
    }


def ytdlp_options(output_template: str, media_type: str) -> dict[str, Any]:
    options: dict[str, Any] = {
        "outtmpl": output_template,
        "quiet": True,
        "noplaylist": True,
        "restrictfilenames": True,
        "js_runtimes": {YTDLP_JS_RUNTIME: {}},
    }
    if media_type == "audio":
        options.update({
            "format": "bestaudio/best",
            "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
        })
    else:
        options.update({"format": "bestvideo*+bestaudio/best", "merge_output_format": "mp4"})
    return options


def is_public_http_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return False
    hostname = (parsed.hostname or "").lower()
    if not hostname or hostname == "localhost" or hostname.endswith(".localhost") or hostname.endswith(".local"):
        return False
    try:
        addr = ipaddress.ip_address(hostname)
    except ValueError:
        return True
    return not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def download_public_url(url: str, media_type: str, workdir: str) -> tuple[str, dict[str, Any]]:
    if not is_public_http_url(url):
        raise ValueError("Only public HTTP(S) URLs are supported.")
    template = str(Path(workdir) / "download.%(ext)s")
    try:
        with yt_dlp.YoutubeDL(ytdlp_options(template, media_type)) as downloader:
            info = downloader.extract_info(url, download=True)
            downloaded = downloader.prepare_filename(info)
    except Exception as exc:
        text = str(exc)
        if "403" in text or "Forbidden" in text:
            raise RuntimeError(
                "The public URL returned HTTP 403. The source may require authentication, "
                "be region-restricted, or block automated access; DRM and access restrictions are not bypassed."
            ) from exc
        raise RuntimeError(f"Unable to access the public media URL: {text}") from exc
    matches = glob.glob(str(Path(workdir) / "download.*"))
    if not matches:
        raise RuntimeError("The media URL did not produce a downloadable file.")
    return matches[0] if downloaded not in matches else downloaded, info


def update_job(job_id: str, **values: Any) -> None:
    with jobs_lock:
        jobs[job_id].update(values)


def run_job(job_id: str, worker, user_id: str, document_id: ObjectId | None) -> None:
    update_job(job_id, status="processing", progress=5)
    collections()["processing_jobs"].update_one(
        {"_id": parse_object_id(job_id), "user_id": parse_object_id(user_id)},
        {"$set": {"status": "processing", "progress": 5, "updated_at": utc_now()}},
    )
    try:
        def set_progress(progress: int) -> None:
            update_job(job_id, progress=progress)
            collections()["processing_jobs"].update_one(
                {"_id": parse_object_id(job_id), "user_id": parse_object_id(user_id)},
                {"$set": {"progress": progress, "updated_at": utc_now()}},
            )

        result = worker(set_progress)
        update_job(job_id, status="completed", progress=100, result=result)
        update_document_status(document_id, "COMPLETED", result)
        collections()["processing_jobs"].update_one(
            {"_id": parse_object_id(job_id), "user_id": parse_object_id(user_id)},
            {"$set": {"status": "completed", "progress": 100, "updated_at": utc_now()}},
        )
    except Exception as exc:
        print(f"JOB {job_id} ERROR: {exc}")
        update_job(job_id, status="failed", progress=100, error=str(exc))
        update_document_status(document_id, "FAILED", {"error": str(exc)})
        collections()["processing_jobs"].update_one(
            {"_id": parse_object_id(job_id), "user_id": parse_object_id(user_id)},
            {"$set": {"status": "failed", "progress": 100, "error_message": str(exc), "updated_at": utc_now()}},
        )


def start_job(worker, source_type: str, user_id: str, document_id: ObjectId | None = None) -> str:
    job_object_id = ObjectId()
    job_id = str(job_object_id)
    with jobs_lock:
        jobs[job_id] = {"job_id": job_id, "source_type": source_type, "status": "queued", "progress": 0}
    collections()["processing_jobs"].insert_one(
        {
            "_id": job_object_id,
            "user_id": parse_object_id(user_id),
            "document_id": document_id,
            "job_type": source_type,
            "status": "queued",
            "progress": 0,
            "error_message": None,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    threading.Thread(target=run_job, args=(job_id, worker, user_id, document_id), daemon=True).start()
    return job_id


def staged_upload(field_name: str, allowed: set[str]) -> tuple[Any, str] | tuple[None, None]:
    uploaded = request.files.get(field_name)
    if not uploaded or not uploaded.filename:
        return None, None
    ext = extension(uploaded.filename)
    if ext not in allowed:
        raise ValueError(f"Unsupported file format. Allowed: {', '.join(sorted(allowed))}")
    return uploaded, uploaded.filename


@app.errorhandler(413)
def request_too_large(_error):
    return error_response("File is too large. The configured maximum is 500 MB.", 413)


def public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(user["_id"]),
        "full_name": user.get("full_name", ""),
        "email": user.get("email", ""),
        "role": "USER",
        "status": "APPROVED",
        "is_active": bool(user.get("is_active")),
        "created_at": user.get("created_at").isoformat() if user.get("created_at") else None,
        "last_login": user.get("last_login").isoformat() if user.get("last_login") else None,
    }


def create_document_record(user_id: ObjectId, source_name: str, source_type: str, metadata: dict[str, Any] | None = None) -> ObjectId:
    now = utc_now()
    result = collections()["documents"].insert_one(
        {
            "user_id": user_id,
            "filename": secure_filename(source_name) or "source",
            "original_filename": source_name,
            "source_type": source_type,
            "storage_path": None,
            "processing_status": "PROCESSING",
            "uploaded_at": now,
            "updated_at": now,
            "metadata": metadata or {},
        }
    )
    return result.inserted_id


def update_document_status(document_id: ObjectId | None, status: str, metadata: dict[str, Any] | None = None) -> None:
    if not document_id:
        return
    update: dict[str, Any] = {"processing_status": status, "updated_at": utc_now()}
    if metadata:
        update["metadata"] = metadata
    collections()["documents"].update_one({"_id": document_id}, {"$set": update})


def require_auth_csrf():
    try:
        require_csrf()
    except PermissionError as exc:
        return error_response(str(exc), 403)
    return None


def create_session(user: dict[str, Any]) -> tuple[str, str]:
    sessions = collections()["sessions"]
    session_id = ObjectId()
    refresh_token = create_refresh_token(str(user["_id"]), str(session_id))
    sessions.insert_one(
        {
            "_id": session_id,
            "user_id": user["_id"],
            "refresh_token_hash": hash_token(refresh_token),
            "created_at": utc_now(),
            "expires_at": utc_now() + timedelta(days=int(os.getenv("REFRESH_TOKEN_DAYS", "30"))),
            "revoked_at": None,
            "device_information": {
                "user_agent": request.headers.get("User-Agent", "")[:256],
            },
        }
    )
    return str(session_id), refresh_token


@app.route("/api/auth/csrf", methods=["GET"])
def csrf_token():
    token = issue_csrf_token()
    response = make_response(jsonify({"csrf_token": token}))
    secure = os.getenv("AUTH_COOKIE_SECURE", "false").casefold() == "true"
    response.set_cookie(
        CSRF_COOKIE,
        token,
        httponly=False,
        secure=secure,
        samesite=os.getenv("AUTH_COOKIE_SAMESITE", "Lax"),
        path="/",
    )
    return response


@app.route("/api/auth/register", methods=["POST"])
def register():
    csrf_error = require_auth_csrf()
    if csrf_error:
        return csrf_error
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name", "")).strip()
    password = str(data.get("password", ""))
    if len(full_name) < 2 or len(full_name) > 120:
        return error_response("Full name must be between 2 and 120 characters.", 400)
    if password != str(data.get("confirm_password", "")):
        return error_response("Passwords do not match.", 400)
    try:
        email = validate_email(data.get("email"))
        password_hash = hash_password(password)
    except ValueError as exc:
        return error_response(str(exc), 400)

    users = collections()["users"]
    if users.find_one({"email_normalized": normalize_email(email)}, {"_id": 1}):
        return error_response("An account with that email already exists.", 409)
    now = utc_now()
    try:
        result = users.insert_one(
            {
                "full_name": full_name,
                "email": email,
                "email_normalized": normalize_email(email),
                "password_hash": password_hash,
                "role": "USER",
                "status": "APPROVED",
                "is_active": True,
                "created_at": now,
                "updated_at": now,
                "last_login": None,
            }
        )
    except Exception as exc:
        if "duplicate key" in str(exc).casefold():
            return error_response("An account with that email already exists.", 409)
        raise
    write_audit("USER_REGISTERED", target_user_id=result.inserted_id)
    return jsonify(
        {
            "message": "Registration successful! You can now sign in."
        }
    ), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    csrf_error = require_auth_csrf()
    if csrf_error:
        return csrf_error
    data = request.get_json(silent=True) or {}
    try:
        email = validate_email(data.get("email"))
    except ValueError:
        return error_response("Invalid email or password.", 401)
    user = collections()["users"].find_one({"email_normalized": normalize_email(email)})
    password_ok = bool(user and verify_password(user.get("password_hash", ""), str(data.get("password", ""))))
    if not user or not password_ok:
        return error_response("Invalid email or password.", 401)
    if user.get("status") != "APPROVED" or not user.get("is_active"):
        return error_response("Account access is unavailable.", 403)

    access_token = create_access_token(str(user["_id"]), "USER")
    _, refresh_token = create_session(user)
    collections()["users"].update_one(
        {"_id": user["_id"]},
        {"$set": {"last_login": utc_now(), "updated_at": utc_now()}},
    )
    write_audit("USER_LOGIN", actor_id=user["_id"])
    response = make_response(jsonify({"user": public_user(user)}))
    return set_auth_cookies(response, access_token, refresh_token, issue_csrf_token())


@app.route("/api/auth/refresh", methods=["POST"])
def refresh():
    csrf_error = require_auth_csrf()
    if csrf_error:
        return csrf_error
    raw_token = request.cookies.get(REFRESH_COOKIE)
    if not raw_token:
        return error_response("Authentication required.", 401)
    try:
        payload = decode_refresh_token(raw_token)
        session_id = parse_object_id(payload["sid"])
        user_id = parse_object_id(payload["sub"])
    except (ValueError, jwt.InvalidTokenError, RuntimeError):
        return error_response("Invalid session.", 401)

    sessions = collections()["sessions"]
    session = sessions.find_one(
        {
            "_id": session_id,
            "user_id": user_id,
            "refresh_token_hash": hash_token(raw_token),
            "revoked_at": None,
            "expires_at": {"$gt": utc_now()},
        }
    )
    user = collections()["users"].find_one({"_id": user_id})
    if not session or not user or user.get("status") != "APPROVED" or not user.get("is_active"):
        return error_response("Invalid session.", 401)

    sessions.update_one({"_id": session_id}, {"$set": {"revoked_at": utc_now()}})
    access_token = create_access_token(str(user["_id"]), "USER")
    _, refresh_token = create_session(user)
    write_audit("SESSION_REFRESHED", actor_id=user["_id"])
    response = make_response(jsonify({"user": public_user(user)}))
    return set_auth_cookies(response, access_token, refresh_token, issue_csrf_token())


@app.route("/api/auth/logout", methods=["POST"])
@authenticated()
def logout():
    raw_token = request.cookies.get(REFRESH_COOKIE)
    if raw_token:
        collections()["sessions"].update_one(
            {"user_id": g.current_user_id, "refresh_token_hash": hash_token(raw_token), "revoked_at": None},
            {"$set": {"revoked_at": utc_now()}},
        )
    write_audit("USER_LOGOUT", actor_id=g.current_user_id)
    return clear_auth_cookies(make_response(jsonify({"message": "Logged out."})))


@app.route("/api/auth/me", methods=["GET"])
@authenticated(require_csrf_for_state_change=False)
def me():
    return jsonify({"user": public_user(g.current_user)})


@app.route("/api/auth/forgot-password", methods=["POST"])
def forgot_password():
    csrf_error = require_auth_csrf()
    if csrf_error:
        return csrf_error
    data = request.get_json(silent=True) or {}
    try:
        email = validate_email(data.get("email"))
    except ValueError:
        email = ""
    user = collections()["users"].find_one({"email_normalized": normalize_email(email)}) if email else None
    if user:
        raw_token = uuid.uuid4().hex + secrets.token_urlsafe(24)
        collections()["password_reset_tokens"].insert_one(
            {
                "token_hash": hash_token(raw_token),
                "user_id": user["_id"],
                "created_at": utc_now(),
                "expires_at": utc_now() + timedelta(minutes=30),
            }
        )
        write_audit("PASSWORD_RESET_REQUESTED", target_user_id=user["_id"])
        # Delivery is intentionally not implemented here; never return the token in production.
    return jsonify({"message": "If the account exists, password reset instructions will be sent."})


@app.route("/api/auth/reset-password", methods=["POST"])
def reset_password():
    csrf_error = require_auth_csrf()
    if csrf_error:
        return csrf_error
    data = request.get_json(silent=True) or {}
    try:
        password_hash = hash_password(str(data.get("password", "")))
    except ValueError as exc:
        return error_response(str(exc), 400)
    token = str(data.get("token", ""))
    reset = collections()["password_reset_tokens"].find_one(
        {"token_hash": hash_token(token), "expires_at": {"$gt": utc_now()}}
    )
    if not reset:
        return error_response("Invalid or expired reset token.", 400)
    collections()["users"].update_one(
        {"_id": reset["user_id"]},
        {"$set": {"password_hash": password_hash, "updated_at": utc_now()}},
    )
    collections()["sessions"].update_many(
        {"user_id": reset["user_id"], "revoked_at": None},
        {"$set": {"revoked_at": utc_now()}},
    )
    collections()["password_reset_tokens"].delete_one({"_id": reset["_id"]})
    write_audit("PASSWORD_RESET_COMPLETED", target_user_id=reset["user_id"])
    return jsonify({"message": "Password reset successfully."})


@app.route("/api/user/profile", methods=["GET"])
@authenticated(require_csrf_for_state_change=False)
def user_profile():
    return jsonify({"user": public_user(g.current_user)})


@app.route("/api/user/profile", methods=["PATCH"])
@authenticated()
def update_profile():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("full_name", "")).strip()
    if len(full_name) < 2 or len(full_name) > 120:
        return error_response("Full name must be between 2 and 120 characters.", 400)
    collections()["users"].update_one(
        {"_id": g.current_user_id},
        {"$set": {"full_name": full_name, "updated_at": utc_now()}},
    )
    write_audit("PROFILE_UPDATED", actor_id=g.current_user_id)
    updated = collections()["users"].find_one({"_id": g.current_user_id})
    return jsonify({"user": public_user(updated)})


@app.route("/api/user/change-password", methods=["POST"])
@authenticated()
def change_password():
    data = request.get_json(silent=True) or {}
    if not verify_password(g.current_user.get("password_hash", ""), str(data.get("current_password", ""))):
        return error_response("Current password is incorrect.", 400)
    try:
        new_hash = hash_password(str(data.get("new_password", "")))
    except ValueError as exc:
        return error_response(str(exc), 400)
    collections()["users"].update_one(
        {"_id": g.current_user_id},
        {"$set": {"password_hash": new_hash, "updated_at": utc_now()}},
    )
    collections()["sessions"].update_many(
        {"user_id": g.current_user_id, "revoked_at": None},
        {"$set": {"revoked_at": utc_now()}},
    )
    write_audit("PASSWORD_CHANGED", actor_id=g.current_user_id)
    return clear_auth_cookies(make_response(jsonify({"message": "Password changed. Please sign in again."})))


@app.route("/health", methods=["GET"])
def health():
    try:
        check_connection()
    except Exception:
        return jsonify({"status": "degraded", "database": "unavailable"}), 503
    return jsonify(
        {
            "status": "ok",
            "database": "ok",
            "vectorstore_ready": faiss_manager.root.exists(),
            "active_jobs": len(jobs),
        }
    )


@app.route("/processing-status/<job_id>", methods=["GET"])
@authenticated(require_csrf_for_state_change=False)
def processing_status(job_id: str):
    try:
        job_object_id = parse_object_id(job_id)
    except ValueError:
        return error_response("Processing job not found.", 404)
    persisted = collections()["processing_jobs"].find_one(
        {"_id": job_object_id, "user_id": g.current_user_id}
    )
    if not persisted:
        return error_response("Processing job not found.", 404)
    with jobs_lock:
        job = jobs.get(job_id)
    if job:
        return jsonify(job)
    return jsonify(
        {
            "job_id": job_id,
            "status": persisted["status"],
            "progress": persisted["progress"],
            "error": persisted.get("error_message"),
        }
    )


@app.route("/remove-source", methods=["POST"])
@authenticated()
def remove_source_route():
    data = request.get_json(silent=True) or {}
    source_name = str(data.get("source_name", "")).strip()
    if not source_name:
        return error_response("source_name is required", 400)
    removed = remove_source(str(g.current_user_id), source_name)
    if not removed:
        return error_response("Source was not found.", 404)
    collections()["documents"].delete_many(
        {"user_id": g.current_user_id, "original_filename": source_name}
    )
    write_audit(
        "SOURCE_REMOVED",
        actor_id=g.current_user_id,
        safe_metadata={"source_name_length": len(source_name)},
    )
    return jsonify({"removed_chunks": removed, "source_name": source_name})


@app.route("/chat", methods=["POST"])
@authenticated()
def chat():
    data = request.get_json(silent=True) or {}
    question = str(data.get("message", "")).strip()
    if not question:
        return error_response("Empty message", 400)
    try:
        context, sources = get_context(str(g.current_user_id), question)
        if not context:
            system = (
                "You are a helpful assistant. No uploaded source contained relevant context. "
                "Tell the user that the answer could not be found in uploaded sources; do not invent a source citation."
            )
        else:
            system = (
                "Answer only from the supplied uploaded-source context. If the answer is not present, "
                "say it could not be found in the uploaded sources. Do not claim transcription is perfect. "
                "Cite the source name and page or timestamp when provided.\n\n"
                f"Context:\n{context}"
            )
        answer = ask_groq(system, question)
        return jsonify({"answer": answer, "sources": sources})
    except Exception as exc:
        text = str(exc)
        if "model_decommissioned" in text:
            return error_response("Model outdated. Update GROQ_MODEL.", 500)
        if "api_key" in text.lower():
            return error_response("Invalid API key.", 500)
        return error_response(text, 500)


@app.route("/upload-pdf", methods=["POST"])
@authenticated()
def upload_pdf():
    uploaded = request.files.get("file")
    if not uploaded or not uploaded.filename:
        return error_response("No file provided", 400)
    if extension(uploaded.filename) != ".pdf":
        return error_response("File must be PDF", 400)
    path = str(Path(tempfile.gettempdir()) / f"pdf_{uuid.uuid4().hex}.pdf")
    document_id = create_document_record(g.current_user_id, uploaded.filename, "PDF")
    try:
        uploaded.save(path)
        raw_docs = PyPDFLoader(path).load()
        docs = []
        for raw in raw_docs:
            page_number = int(raw.metadata.get("page", 0)) + 1
            docs.extend(split_document(new_document(raw.page_content, "pdf", uploaded.filename, page_number=page_number)))
        chunks = add_docs(str(g.current_user_id), docs)
        update_document_status(document_id, "COMPLETED", {"pages": len(raw_docs), "chunks": chunks})
        return jsonify({"msg": "PDF processed", "pages": len(raw_docs), "chunks": chunks})
    except Exception as exc:
        update_document_status(document_id, "FAILED", {"error": str(exc)})
        return error_response(str(exc), 500)
    finally:
        if os.path.exists(path):
            os.remove(path)


@app.route("/upload-image", methods=["POST"])
@authenticated()
def upload_image():
    try:
        uploaded, source_name = staged_upload("file", IMAGE_EXTENSIONS)
        if not uploaded:
            return error_response("No file", 400)
        path = str(Path(tempfile.gettempdir()) / f"img_{uuid.uuid4().hex}{extension(source_name)}")
        document_id = create_document_record(g.current_user_id, source_name, "IMAGE")
        uploaded.save(path)
        text = pytesseract.image_to_string(Image.open(path)).strip()
        if not text:
            return error_response("No text found", 422)
        chunks = split_document(new_document(text, "image", source_name))
        indexed = add_docs(str(g.current_user_id), chunks)
        update_document_status(document_id, "COMPLETED", {"chars": len(text), "chunks": indexed})
        return jsonify({"msg": "Image processed", "chars": len(text), "chunks": indexed})
    except ValueError as exc:
        return error_response(str(exc), 400)
    except Exception as exc:
        if "document_id" in locals():
            update_document_status(document_id, "FAILED", {"error": str(exc)})
        return error_response(str(exc), 500)
    finally:
        if "path" in locals() and os.path.exists(path):
            os.remove(path)


def url_job(url: str, media_type: str, user_id: str):
    def worker(progress):
        with tempfile.TemporaryDirectory(prefix=f"rag-url-{media_type}-") as workdir:
            path, info = download_public_url(url, media_type, workdir)
            progress(25)
            if media_type == "audio":
                result = transcribe_and_index(path, info.get("title") or url, "audio", user_id)
            else:
                duration = float(info.get("duration") or 0)
                if duration > MAX_VIDEO_SECONDS:
                    raise ValueError(f"Video is longer than the configured {MAX_VIDEO_SECONDS} second limit.")
                result = process_video(path, info.get("title") or url, user_id)
            result["title"] = info.get("title")
            result["source_name"] = info.get("title") or url
            result["duration_seconds"] = info.get("duration")
            progress(90)
            return result
    return worker


def create_upload_job(allowed: set[str], job_type: str, user_id: str):
    uploaded, source_name = staged_upload("file", allowed)
    if not uploaded:
        return None, error_response("No file uploaded", 400)
    safe_name = secure_filename(source_name) or f"upload{extension(source_name)}"
    workdir = tempfile.mkdtemp(prefix=f"rag-upload-{job_type}-")
    path = str(Path(workdir) / safe_name)
    uploaded.save(path)
    document_id = create_document_record(
        parse_object_id(user_id),
        source_name,
        "AUDIO" if job_type == "audio" else "VIDEO",
    )
    if job_type == "audio":
        worker = stored_file_job(path, workdir, source_name, "audio", user_id)
    else:
        worker = stored_file_job(path, workdir, source_name, "video", user_id)
    return start_job(worker, job_type, user_id, document_id), None


def stored_file_job(path: str, workdir: str, source_name: str, media_type: str, user_id: str):
    def worker(progress):
        try:
            progress(20)
            result = (
                transcribe_and_index(path, source_name, "audio", user_id)
                if media_type == "audio"
                else process_video(path, source_name, user_id)
            )
            progress(90)
            return result
        finally:
            for candidate in Path(workdir).glob("*"):
                candidate.unlink(missing_ok=True)
            Path(workdir).rmdir()
    return worker


@app.route("/upload-audio", methods=["POST"])
@authenticated()
def upload_audio():
    try:
        job_id, response = create_upload_job(AUDIO_EXTENSIONS, "audio", str(g.current_user_id))
        if response:
            return response
        return jsonify({"job_id": job_id, "status": "queued"}), 202
    except ValueError as exc:
        return error_response(str(exc), 400)


@app.route("/upload-video", methods=["POST"])
@authenticated()
def upload_video():
    try:
        job_id, response = create_upload_job(VIDEO_EXTENSIONS, "video", str(g.current_user_id))
        if response:
            return response
        return jsonify({"job_id": job_id, "status": "queued"}), 202
    except ValueError as exc:
        return error_response(str(exc), 400)


@app.route("/audio-url", methods=["POST"])
@authenticated()
def audio_url():
    data = request.get_json(silent=True) or {}
    url = str(data.get("url", "")).strip()
    if not url:
        return error_response("No URL provided", 400)
    document_id = create_document_record(g.current_user_id, url, "AUDIO", {"url": url})
    return jsonify({"job_id": start_job(url_job(url, "audio", str(g.current_user_id)), "audio-url", str(g.current_user_id), document_id), "status": "queued"}), 202


@app.route("/video-url", methods=["POST"])
@authenticated()
def video_url():
    data = request.get_json(silent=True) or {}
    url = str(data.get("url", "")).strip()
    if not url:
        return error_response("No URL provided", 400)
    document_id = create_document_record(g.current_user_id, url, "VIDEO", {"url": url})
    return jsonify({"job_id": start_job(url_job(url, "video", str(g.current_user_id)), "video-url", str(g.current_user_id), document_id), "status": "queued"}), 202


@app.route("/youtube", methods=["POST"])
@authenticated()
def youtube():
    data = request.get_json(silent=True) or {}
    url = str(data.get("url", "")).strip()
    if not url:
        return error_response("No URL", 400)
    document_id = create_document_record(g.current_user_id, url, "YOUTUBE", {"url": url})
    return jsonify({"job_id": start_job(url_job(url, "video", str(g.current_user_id)), "youtube", str(g.current_user_id), document_id), "status": "queued"}), 202


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
