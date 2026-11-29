# Data Model

## Persistence classification

No database, ORM, entity classes, migrations, or persistent schema are present. The application uses an in-memory FAISS vector store containing LangChain document chunks. The source PDF and text sample are files, not modeled database entities.

## Runtime document model

- **Document chunk:** text content produced by `CharacterTextSplitter`, with LangChain document metadata where supplied by the PDF loader.
- **PDF page document:** page-level document emitted by `PyPDFLoader` before splitting.
- **OCR text document:** one text string extracted by Tesseract and then split.
- **Transcript document:** one Whisper transcript string and then split.
- **Query context:** concatenated content from the five nearest FAISS documents; it is placed into the Groq system prompt.

## Relationships and ownership

- PDF pages, OCR text, and transcript text all become chunks in the same process-local FAISS index.
- `vectorstore` owns indexed chunks for the lifetime of the Flask process.
- There is no user, session, conversation, upload record, or durable document identifier.
- Temporary PDF/image/audio files are created for processing and deleted in `finally` blocks.

## Key entities

1. **FAISS vectorstore:** process-local retrieval index; initialized on first successful ingestion.
2. **LangChain Document:** chunk content and loader metadata used for similarity search.
3. **Groq chat completion:** transient generated answer; not persisted.
4. **Whisper transcription result:** transient transcript text used for indexing.
5. **OCR result:** transient extracted text used for indexing.

## Transaction boundaries

There are no database transactions. A request may partially complete before an exception; FAISS mutation is in-process and no lock or rollback mechanism is defined.

