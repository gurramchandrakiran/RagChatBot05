# Activate venv → venv\Scripts\activate

from flask import Flask, request, jsonify
from flask_cors import CORS
import os, uuid, glob

from langchain_community.document_loaders import PyPDFLoader
from langchain.text_splitter import CharacterTextSplitter
from langchain_community.embeddings import HuggingFaceEmbeddings
from langchain_community.vectorstores import FAISS

from PIL import Image
import pytesseract

import yt_dlp
import whisper
from groq import Groq

app = Flask(__name__)
CORS(app)

# ══════════════════════════════════════════════
# CONFIG (SAFE)
# ══════════════════════════════════════════════
GROQ_API_KEY = os.environ.get("GROQ_API_KEY")

if not GROQ_API_KEY:
    raise ValueError("❌ GROQ_API_KEY not set. Please set environment variable.")

groq_client = Groq(api_key=GROQ_API_KEY)

# ✅ UPDATED MODEL (IMPORTANT FIX)
GROQ_MODEL = os.environ.get("GROQ_MODEL", "llama-3.1-8b-instant")

# ══════════════════════════════════════════════
# GLOBALS
# ══════════════════════════════════════════════
vectorstore = None

# ══════════════════════════════════════════════
# LOAD MODELS
# ══════════════════════════════════════════════
print("⏳ Loading embeddings...")
embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")

print("⏳ Loading Whisper...")
whisper_model = whisper.load_model("base")

splitter = CharacterTextSplitter(chunk_size=500, chunk_overlap=100)
print("✅ Ready.")

# ══════════════════════════════════════════════
# HELPERS
# ══════════════════════════════════════════════
def add_docs(docs):
    global vectorstore
    if not docs:
        return
    if vectorstore:
        vectorstore.add_documents(docs)
    else:
        vectorstore = FAISS.from_documents(docs, embeddings)

def ask_groq(system_prompt: str, user_question: str) -> str:
    try:
        response = groq_client.chat.completions.create(
            model=GROQ_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_question},
            ],
            max_tokens=512,
            temperature=0.2,
        )
        return response.choices[0].message.content.strip()
    except Exception as e:
        print(f"GROQ ERROR: {e}")
        raise e

def get_context(question: str, k: int = 5) -> str:
    if vectorstore is None:
        return ""
    docs = vectorstore.similarity_search(question, k=k)
    return "\n\n".join(d.page_content for d in docs)

# ══════════════════════════════════════════════
# ROUTES
# ══════════════════════════════════════════════

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "vectorstore_ready": vectorstore is not None})

@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json(silent=True) or {}
    question = data.get("message", "").strip()

    if not question:
        return jsonify({"error": "Empty message"}), 400

    try:
        context = get_context(question)

        if context:
            system = (
                "You are a helpful AI assistant. "
                "Use the context below to answer accurately. "
                "If not found, answer from general knowledge.\n\n"
                f"Context:\n{context}"
            )
        else:
            system = "You are a helpful, knowledgeable AI assistant."

        answer = ask_groq(system, question)
        return jsonify({"answer": answer})

    except Exception as e:
        error_msg = str(e)
        print(f"CHAT ERROR: {error_msg}")

        if "model_decommissioned" in error_msg:
            return jsonify({"error": "Model outdated. Update model name."}), 500

        if "api_key" in error_msg.lower():
            return jsonify({"error": "Invalid API key"}), 500

        return jsonify({"error": error_msg}), 500

@app.route("/upload-pdf", methods=["POST"])
def upload_pdf():
    f = request.files.get("file")

    if not f:
        return jsonify({"error": "No file provided"}), 400

    if not f.filename.lower().endswith(".pdf"):
        return jsonify({"error": "File must be PDF"}), 400

    path = f"/tmp/pdf_{uuid.uuid4().hex}.pdf"

    try:
        f.save(path)
        raw_docs = PyPDFLoader(path).load()
        docs = splitter.split_documents(raw_docs)
        add_docs(docs)

        return jsonify({
            "msg": "PDF processed",
            "pages": len(raw_docs),
            "chunks": len(docs)
        })

    except Exception as e:
        print(f"PDF ERROR: {e}")
        return jsonify({"error": str(e)}), 500

    finally:
        if os.path.exists(path):
            os.remove(path)

@app.route("/upload-image", methods=["POST"])
def upload_image():
    f = request.files.get("file")

    if not f:
        return jsonify({"error": "No file"}), 400

    ext = os.path.splitext(f.filename)[1].lower()

    if ext not in [".png", ".jpg", ".jpeg", ".bmp", ".webp"]:
        return jsonify({"error": "Invalid image type"}), 400

    path = f"/tmp/img_{uuid.uuid4().hex}{ext}"

    try:
        f.save(path)
        text = pytesseract.image_to_string(Image.open(path)).strip()

        if not text:
            return jsonify({"error": "No text found"}), 422

        add_docs(splitter.create_documents([text]))

        return jsonify({
            "msg": "Image processed",
            "chars": len(text)
        })

    except Exception as e:
        print(f"IMAGE ERROR: {e}")
        return jsonify({"error": str(e)}), 500

    finally:
        if os.path.exists(path):
            os.remove(path)

@app.route("/youtube", methods=["POST"])
def youtube():
    data = request.get_json(silent=True) or {}
    url = data.get("url", "").strip()

    if not url:
        return jsonify({"error": "No URL"}), 400

    uid = uuid.uuid4().hex
    audio_base = f"/tmp/audio_{uid}"

    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": f"{audio_base}.%(ext)s",
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "wav"}
        ],
        "quiet": True,
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)

            duration = info.get("duration", 0)

# ❌ Reject long videos (>300 sec = 5 min)
            if duration > 300:
                 return jsonify({
                 "error": "Video too long. Please upload video under 5 minutes."
                }), 400

        matches = glob.glob(f"{audio_base}.*")

        if not matches:
            return jsonify({"error": "Download failed"}), 500

        result = whisper_model.transcribe(matches[0], fp16=False)
        text = result["text"].strip()

        if not text:
            return jsonify({"error": "No speech detected"}), 422

        add_docs(splitter.create_documents([text]))

        return jsonify({
            "msg": "YouTube processed",
            "title": info.get("title"),
            "chars": len(text)
        })

    except Exception as e:
        print(f"YOUTUBE ERROR: {e}")
        return jsonify({"error": str(e)}), 500

    finally:
        for fp in glob.glob(f"{audio_base}.*"):
            try:
                os.remove(fp)
            except:
                pass

# ══════════════════════════════════════════════
# RUN
# ══════════════════════════════════════════════
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)