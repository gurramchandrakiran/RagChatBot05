# Project Structure

## Classification

Full-stack application composed of a React/Vite browser client, an Express proxy, and a Flask machine-learning service. It is not a monorepo package workspace in the build-tool sense, but it contains independently runnable JavaScript and Python services.

## Runtime topology

`client/myapp` is the active-looking Vite client. It renders a single chat page from `src/main.jsx` and `src/App.jsx`. The browser calls the Express service at port 5000. `server/index.js` forwards requests to Flask at `127.0.0.1:8000`, handling CORS, JSON parsing, multipart staging, timeouts, and cleanup. `ml-service/app.py` owns ingestion, retrieval, transcription, OCR, and Groq generation.

## Functional areas

- **Chat and retrieval:** submit questions, retrieve up to five similar chunks, and generate an answer.
- **PDF ingestion:** load PDF pages, split text, and add chunks to FAISS.
- **Image ingestion:** OCR supported raster formats and index extracted text.
- **YouTube ingestion:** download audio, transcribe videos up to five minutes, and index transcript text.
- **Operational health:** report proxy health and whether the Flask FAISS index is initialized.
- **Presentation state:** maintain chat messages, loading indicators, toast notifications, and source readiness flags.

## Source layout

- `client/myapp/src`: active rich React UI and Vite entrypoint.
- `client/myapp/myapp/src`: nested duplicate starter scaffold; its `App.jsx` is a simpler, older UI and is not referenced by the outer Vite app.
- `server/index.js`: single Express proxy module.
- `ml-service/app.py`: single Flask/RAG module.
- `ml-service/test_groq.py`: manual Groq credential/model diagnostic script.
- `srkr_doc_bot.pdf`, `ml-service/sample.txt`: local ingestion/sample data.
- `server/uploads`: runtime temporary upload artifacts currently present in the workspace.

## Configuration/build files

- `client/myapp/package.json` and `vite.config.js`: Vite/React scripts and dependencies.
- `server/package.json`: Express proxy dependencies; no automated test script is defined.
- `ml-service/.env`: secret/runtime configuration loaded by Flask; values are intentionally not documented.
- `.gitignore` files exclude virtual environments, bytecode, and `.env`.

## Boundary note

The same source filename is intentionally anchored once per runtime unit. The active client is the outer `client/myapp`; the nested scaffold is legacy/unreachable from the active entrypoint.

