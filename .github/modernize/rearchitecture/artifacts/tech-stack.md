# Technology Stack

## Client

- React `^19.2.4` and React DOM `^19.2.4`.
- Vite `^8.0.1`, `@vitejs/plugin-react` `^6.0.1`.
- Axios `^1.14.0`.
- ESLint `^9.39.4` with React hooks/refresh plugins.
- JavaScript/JSX; no TypeScript configuration is present.

## Proxy

- Node.js package using CommonJS `require`.
- Express `^5.2.1`.
- Axios `^1.14.0`.
- Multer `^2.1.1` for upload staging.
- Form Data `^4.0.6` for multipart forwarding.
- CORS `^2.8.6`.
- No Node engine declaration and no automated test runner configured.

## ML service

- Python Flask with Flask-CORS.
- LangChain community PDF loader, character splitter, HuggingFace embeddings, and FAISS vector store.
- Hugging Face model `all-MiniLM-L6-v2`.
- Whisper `base` model for transcription.
- `yt_dlp` plus FFmpeg post-processing for YouTube audio.
- Pillow and `pytesseract` for image OCR.
- Groq SDK with environment-selected model defaulting to `openai/gpt-oss-20b`.
- `python-dotenv` loads `ml-service/.env`.
- No Python dependency manifest is present in the repository; the checked-in `ml-service/venv` is a local environment and is excluded from source artifacts.

## Runtime constraints

- Client defaults to port 5173, proxy to port 5000, Flask to port 8000.
- Flask loads large embedding and Whisper models during import/startup.
- FAISS is in-memory and process-local; there is no persistence layer.
- OCR depends on a locally available Tesseract executable; YouTube processing depends on FFmpeg.
- Groq API credentials are required at Flask startup.

