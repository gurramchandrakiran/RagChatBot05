import { useState, useRef, useEffect } from "react";
import { api as axios } from "./api/client";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import "./App.css";

// ─── CONFIG ───────────────────────────────────────────────────────────────────
const API = "http://localhost:5000";

// ─── ICONS (inline SVG) ───────────────────────────────────────────────────────
const Icon = {
  Send: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
    </svg>
  ),
  PDF: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
      <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>
    </svg>
  ),
  Image: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>
      <polyline points="21 15 16 10 5 21"/>
    </svg>
  ),
  YouTube: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22.54 6.42a2.78 2.78 0 0 0-1.95-1.96C18.88 4 12 4 12 4s-6.88 0-8.59.46A2.78 2.78 0 0 0 1.46 6.42 29 29 0 0 0 1 12a29 29 0 0 0 .46 5.58 2.78 2.78 0 0 0 1.95 1.95C5.12 20 12 20 12 20s6.88 0 8.59-.47a2.78 2.78 0 0 0 1.95-1.95A29 29 0 0 0 23 12a29 29 0 0 0-.46-5.58z"/>
      <polygon points="9.75 15.02 15.5 12 9.75 8.98 9.75 15.02"/>
    </svg>
  ),
  Bot: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/>
      <path d="M12 7v4"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/>
    </svg>
  ),
  User: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  ),
  Spinner: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83">
        <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
      </path>
    </svg>
  ),
};

// ─── TOAST ────────────────────────────────────────────────────────────────────
function Toast({ toasts }) {
  return (
    <div style={s.toastContainer}>
      {toasts.map(t => (
        <div key={t.id} style={{ ...s.toast, ...s[`toast_${t.type}`] }}>
          {t.type === "success" ? "✅" : t.type === "error" ? "❌" : "⏳"} {t.msg}
        </div>
      ))}
    </div>
  );
}

// ─── UPLOAD BUTTON ────────────────────────────────────────────────────────────
function UploadBtn({ icon, label, accept, onChange, active, color }) {
  const ref = useRef();
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        style={{ display: "none" }}
        onChange={onChange}
      />
      <button
        onClick={() => ref.current.click()}
        style={{
          ...s.uploadBtn,
          background: active ? color : "rgba(255,255,255,0.07)",
          borderColor: active ? color : "rgba(255,255,255,0.12)",
          color: active ? "#fff" : "rgba(255,255,255,0.7)",
          boxShadow: active ? `0 0 16px ${color}55` : "none",
        }}
        title={label}
      >
        {icon} <span style={{ fontSize: "12px", marginLeft: "6px" }}>{label}</span>
      </button>
    </>
  );
}

// ─── MESSAGE BUBBLE ───────────────────────────────────────────────────────────
function Bubble({ msg }) {
  const isUser = msg.sender === "user";
  const isSystem = msg.sender === "system";

  if (isSystem) {
    return (
      <div className="rag-system-message" style={s.systemMsg}>
        <span className="rag-system-dot" style={s.systemDot} />
        {msg.text}
      </div>
    );
  }

  return (
    <div className={`rag-bubble-row ${isUser ? "rag-bubble-row-user" : "rag-bubble-row-assistant"}`} style={{ ...s.bubbleRow, justifyContent: isUser ? "flex-end" : "flex-start" }}>
      {!isUser && (
        <div className="rag-avatar rag-avatar-assistant" style={{ ...s.avatar, background: "linear-gradient(135deg,#6366f1,#8b5cf6)" }}>
          <Icon.Bot />
        </div>
      )}
      <div className={`rag-bubble ${isUser ? "rag-bubble-user" : "rag-bubble-assistant"}`} style={{ ...s.bubble, ...(isUser ? s.bubbleUser : s.bubbleBot) }}>
        <span className="rag-bubble-text" style={s.bubbleText}>{msg.text}</span>
        <span className="rag-bubble-time" style={s.bubbleTime}>{msg.time}</span>
      </div>
      {isUser && (
        <div className="rag-avatar rag-avatar-user" style={{ ...s.avatar, background: "linear-gradient(135deg,#10b981,#059669)" }}>
          <Icon.User />
        </div>
      )}
    </div>
  );
}

// ─── APP ──────────────────────────────────────────────────────────────────────
export function ChatbotPage() {
  const { user, logout } = useAuth();
  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([
    {
      sender: "bot",
      text: "👋 Hello! I'm your RAG AI Assistant. Upload a PDF, image, or YouTube link — then ask me anything about it.",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    }
  ]);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [pdfUploaded, setPdfUploaded] = useState(false);
  const [imgUploaded, setImgUploaded] = useState(false);
  const [ytProcessed, setYtProcessed] = useState(false);
  const [audioProcessed, setAudioProcessed] = useState(false);
  const [videoProcessed, setVideoProcessed] = useState(false);
  const [sourceStatus, setSourceStatus] = useState({});
  const [sourceNames, setSourceNames] = useState({});
  const [toasts, setToasts] = useState([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [audioUrlLoading, setAudioUrlLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [videoUrlLoading, setVideoUrlLoading] = useState(false);

  const chatEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat, loading]);

  function now() {
    return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function addToast(msg, type = "info", duration = 3500) {
    const id = Date.now();
    setToasts(p => [...p, { id, msg, type }]);
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), duration);
  }

  function addMsg(sender, text) {
    setChat(p => [...p, { sender, text, time: now() }]);
  }

  function setStatus(source, status, detail = "") {
    setSourceStatus(p => ({ ...p, [source]: { status, detail } }));
  }

  async function removeSource(source, sourceName) {
    if (!sourceName) return;
    try {
      await axios.post(`${API}/remove-source`, { source_name: sourceName });
      setSourceNames(p => ({ ...p, [source]: "" }));
      setSourceStatus(p => ({ ...p, [source]: { status: "removed", detail: "" } }));
      if (source === "pdf") setPdfUploaded(false);
      if (source === "image") setImgUploaded(false);
      if (source === "audio" || source === "audio-url") setAudioProcessed(false);
      if (source === "video" || source === "video-url" || source === "youtube") setVideoProcessed(false);
      if (source === "youtube") setYtProcessed(false);
      addMsg("system", `🗑 Removed "${sourceName}" from the knowledge base.`);
    } catch (err) {
      addToast(`Unable to remove source: ${getErrorMessage(err)}`, "error");
    }
  }

  async function waitForJob(jobId, source) {
    for (;;) {
      const response = await axios.get(`${API}/processing-status/${jobId}`, { timeout: 15000 });
      const job = response.data;
      setStatus(source, job.status, `${Math.round(job.progress || 0)}%`);
      if (job.status === "completed") return job.result || {};
      if (job.status === "failed") throw new Error(job.error || "Processing failed.");
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
  }

  function getErrorMessage(err) {
    const data = err.response?.data;
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.detail?.error === "string") return data.detail.error;
    if (typeof data?.error === "string") return data.error;
    return err.message || "Processing failed.";
  }

  // ─── SEND CHAT ─────────────────────────────────────────────────────────────
  const sendMessage = async () => {
    const q = message.trim();
    if (!q || loading) return;

    addMsg("user", q);
    setMessage("");
    setLoading(true);

    try {
      const res = await axios.post(`${API}/chat`, { message: q }, { timeout: 90000 });
      const sources = res.data.sources?.length ? `\n\nSources: ${res.data.sources.join(" · ")}` : "";
      addMsg("bot", `${res.data.answer || "No answer returned."}${sources}`);
    } catch (err) {
      addMsg("bot", `⚠️ ${getErrorMessage(err)}`);
    }
     finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  // ─── PDF UPLOAD ────────────────────────────────────────────────────────────
  const handlePDF = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;

    addMsg("system", `📄 Uploading "${file.name}"…`);
    addToast(`Uploading ${file.name}`, "info");
    setStatus("pdf", "processing", "uploading");

    const form = new FormData();
    form.append("file", file);

    try {
      const res = await axios.post(`${API}/upload-pdf`, form, {
        timeout: 120000,
        onUploadProgress: event => setStatus("pdf", "uploading", `${Math.round((event.loaded / (event.total || file.size)) * 100)}%`),
      });
      const { pages, chunks } = res.data;
      addMsg("system", `✅ PDF ready — ${pages} pages, ${chunks} chunks indexed.`);
      addToast("PDF uploaded!", "success");
      setPdfUploaded(true);
      setSourceNames(p => ({ ...p, pdf: file.name }));
      setStatus("pdf", "completed", `${chunks} chunks`);
    } catch (err) {
      const msg = getErrorMessage(err);
      addMsg("system", `❌ PDF failed: ${msg}`);
      addToast(`PDF error: ${msg}`, "error");
      setStatus("pdf", "failed", msg);
    }
  };

  // ─── IMAGE UPLOAD ──────────────────────────────────────────────────────────
  const handleImage = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;

    addMsg("system", `🖼 Processing "${file.name}"…`);
    addToast("Extracting text from image…", "info");
    setStatus("image", "processing", "OCR");

    const form = new FormData();
    form.append("file", file);

    try {
      const res = await axios.post(`${API}/upload-image`, form, {
        timeout: 60000,
        onUploadProgress: event => setStatus("image", "uploading", `${Math.round((event.loaded / (event.total || file.size)) * 100)}%`),
      });
      const characters = res.data.characters_extracted ?? res.data.chars ?? 0;
      addMsg("system", `✅ Image text extracted — ${characters} characters indexed.`);
      addToast("Image processed!", "success");
      setImgUploaded(true);
      setSourceNames(p => ({ ...p, image: file.name }));
      setStatus("image", "completed", `${characters} chars`);
    } catch (err) {
      const msg = getErrorMessage(err);
      addMsg("system", `❌ Image failed: ${msg}`);
      addToast(`Image error: ${msg}`, "error");
      setStatus("image", "failed", msg);
    }
  };

  const handleMediaFile = async (e, type) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const source = type === "audio" ? "audio" : "video";
    const endpoint = type === "audio" ? "/upload-audio" : "/upload-video";
    addMsg("system", `🎧 Processing "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB)…`);
    addToast(`Processing ${type}…`, "info", 8000);
    setStatus(source, "processing", "uploading");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await axios.post(`${API}${endpoint}`, form, {
        timeout: 120000,
        onUploadProgress: event => setStatus(source, "uploading", `${Math.round((event.loaded / (event.total || file.size)) * 100)}%`),
      });
      const result = await waitForJob(response.data.job_id, source);
      addMsg("system", `✅ ${type[0].toUpperCase() + type.slice(1)} indexed — ${result.chunks || 0} chunks.`);
      addToast(`${type} processed!`, "success");
      if (type === "audio") setAudioProcessed(true);
      else setVideoProcessed(true);
      setSourceNames(p => ({ ...p, [source]: file.name }));
    } catch (err) {
      const msg = getErrorMessage(err);
      addMsg("system", `❌ ${type} failed: ${msg}`);
      addToast(`${type} error: ${msg}`, "error");
      setStatus(source, "failed", msg);
    }
  };

  // ─── YOUTUBE ───────────────────────────────────────────────────────────────
  const handleYoutube = async () => {
    const url = youtubeUrl.trim();
    if (!url) return;

    addMsg("system", `🎥 Transcribing YouTube video… (this may take a few minutes)`);
    addToast("Downloading & transcribing video…", "info", 8000);
    setYtLoading(true);
    setStatus("youtube", "processing", "queued");

    try {
      const res = await axios.post(`${API}/youtube`, { url }, { timeout: 360000 });
      const result = await waitForJob(res.data.job_id, "youtube");
      const title = result.title || url;
      const mins = result.duration_seconds ? Math.round(result.duration_seconds / 60) : "unknown";
      addMsg("system", `✅ "${title}" — ${mins} min video, ${result.chunks || 0} chunks indexed.`);
      addToast("YouTube processed!", "success");
      setYtProcessed(true);
      setSourceNames(p => ({ ...p, youtube: result.source_name || title }));
      setYoutubeUrl("");
    } catch (err) {
      const msg = getErrorMessage(err);
      addMsg("system", `❌ YouTube failed: ${msg}`);
      addToast(`YouTube error: ${msg}`, "error");
      setStatus("youtube", "failed", msg);
    } finally {
      setYtLoading(false);
    }
  };

  const handleUrl = async (type) => {
    const isAudio = type === "audio";
    const url = (isAudio ? audioUrl : videoUrl).trim();
    if (!url) return;
    const source = `${type}-url`;
    const endpoint = isAudio ? "/audio-url" : "/video-url";
    const setLoadingState = isAudio ? setAudioUrlLoading : setVideoUrlLoading;
    setLoadingState(true);
    setStatus(source, "processing", "queued");
    addMsg("system", `🌐 Processing ${type} URL…`);
    try {
      const response = await axios.post(`${API}${endpoint}`, { url }, { timeout: 30000 });
      const result = await waitForJob(response.data.job_id, source);
      addMsg("system", `✅ ${type[0].toUpperCase() + type.slice(1)} URL indexed — ${result.chunks || 0} chunks.`);
      addToast(`${type} URL processed!`, "success");
      if (isAudio) {
        setAudioProcessed(true);
        setAudioUrl("");
      } else {
        setVideoProcessed(true);
        setVideoUrl("");
      }
      setSourceNames(p => ({ ...p, [source]: result.source_name || url }));
    } catch (err) {
      const msg = getErrorMessage(err);
      addMsg("system", `❌ ${type} URL failed: ${msg}`);
      addToast(`${type} URL error: ${msg}`, "error");
      setStatus(source, "failed", msg);
    } finally {
      setLoadingState(false);
    }
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const dataLoaded = pdfUploaded || imgUploaded || ytProcessed || audioProcessed || videoProcessed;

  return (
    <div className="rag-app-shell" style={s.page}>
      <Toast toasts={toasts} />

      {/* ── SIDEBAR ── */}
      <aside className={`rag-sidebar ${sidebarOpen ? "rag-sidebar-open" : ""}`} style={s.sidebar}>
        <div className="rag-brand" style={s.logo}>
          <span className="rag-brand-mark" style={s.logoIcon}>M</span>
          <span className="rag-brand-copy" style={s.logoText}>Multi-RAG<br/><span style={s.logoSub}>AI WORKSPACE</span></span>
        </div>

        <p style={s.sideLabel}>UPLOAD SOURCES</p>

        <UploadBtn
          icon={<Icon.PDF />}
          label={pdfUploaded ? "PDF ✓" : "Upload PDF"}
          accept=".pdf"
          onChange={handlePDF}
          active={pdfUploaded}
          color="#f43f5e"
        />
        <UploadBtn
          icon={<Icon.Image />}
          label={imgUploaded ? "Image ✓" : "Upload Image"}
          accept="image/*"
          onChange={handleImage}
          active={imgUploaded}
          color="#f59e0b"
        />
        <UploadBtn
          icon={<span>🎧</span>}
          label={audioProcessed ? "Audio ✓" : "Upload Audio"}
          accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"
          onChange={e => handleMediaFile(e, "audio")}
          active={audioProcessed}
          color="#06b6d4"
        />
        <UploadBtn
          icon={<span>🎬</span>}
          label={videoProcessed ? "Video ✓" : "Upload Video"}
          accept=".mp4,.mkv,.mov,.avi,.webm,video/*"
          onChange={e => handleMediaFile(e, "video")}
          active={videoProcessed}
          color="#8b5cf6"
        />

        <p style={s.sideLabel}>YOUTUBE</p>
        <div style={s.ytBox}>
          <input
            style={s.ytInput}
            placeholder="Paste YouTube URL…"
            value={youtubeUrl}
            onChange={e => setYoutubeUrl(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleYoutube()}
          />
          <button
            style={{
              ...s.ytBtn,
              opacity: ytLoading || !youtubeUrl.trim() ? 0.5 : 1,
              cursor: ytLoading || !youtubeUrl.trim() ? "not-allowed" : "pointer",
            }}
            onClick={handleYoutube}
            disabled={ytLoading || !youtubeUrl.trim()}
          >
            {ytLoading ? <Icon.Spinner /> : <Icon.YouTube />}
            <span>{ytLoading ? "Processing…" : ytProcessed ? "Done ✓" : "Process"}</span>
          </button>
        </div>
        <p style={s.sideLabel}>PUBLIC MEDIA URLS</p>
        <div style={s.ytBox}>
          <input style={s.ytInput} placeholder="Public audio URL…" value={audioUrl} onChange={e => setAudioUrl(e.target.value)} />
          <button style={{ ...s.ytBtn, background: "linear-gradient(135deg,#0891b2,#0e7490)", opacity: audioUrlLoading || !audioUrl.trim() ? 0.5 : 1 }} onClick={() => handleUrl("audio")} disabled={audioUrlLoading || !audioUrl.trim()}>
            {audioUrlLoading ? <Icon.Spinner /> : <span>🎧</span>}<span>{audioUrlLoading ? "Processing…" : "Process audio"}</span>
          </button>
          <input style={s.ytInput} placeholder="Public video URL…" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} />
          <button style={{ ...s.ytBtn, background: "linear-gradient(135deg,#7c3aed,#6d28d9)", opacity: videoUrlLoading || !videoUrl.trim() ? 0.5 : 1 }} onClick={() => handleUrl("video")} disabled={videoUrlLoading || !videoUrl.trim()}>
            {videoUrlLoading ? <Icon.Spinner /> : <span>🎬</span>}<span>{videoUrlLoading ? "Processing…" : "Process video"}</span>
          </button>
        </div>

        <div className="rag-knowledge-panel" style={s.statusCard}>
          <p style={s.statusTitle}>Knowledge Base</p>
          <div style={s.statusRow}>
            <span style={{ ...s.statusDot, background: pdfUploaded ? "#10b981" : "#374151" }} />
            <span style={s.statusLabel}>PDF{sourceNames.pdf ? ` · ${sourceNames.pdf}` : ""}</span>
            {sourceNames.pdf && <button style={s.removeBtn} onClick={() => removeSource("pdf", sourceNames.pdf)}>×</button>}
          </div>
          <div style={s.statusRow}>
            <span style={{ ...s.statusDot, background: imgUploaded ? "#f59e0b" : "#374151" }} />
            <span style={s.statusLabel}>Image OCR{sourceNames.image ? ` · ${sourceNames.image}` : ""}</span>
            {sourceNames.image && <button style={s.removeBtn} onClick={() => removeSource("image", sourceNames.image)}>×</button>}
          </div>
          <div style={s.statusRow}>
            <span style={{ ...s.statusDot, background: ytProcessed ? "#ef4444" : "#374151" }} />
            <span style={s.statusLabel}>YouTube{sourceNames.youtube ? ` · ${sourceNames.youtube}` : ""}</span>
            {sourceNames.youtube && <button style={s.removeBtn} onClick={() => removeSource("youtube", sourceNames.youtube)}>×</button>}
          </div>
          {[
            ["audio", "Audio", "#06b6d4"],
            ["video", "Video", "#8b5cf6"],
            ["audio-url", "Audio URL", "#06b6d4"],
            ["video-url", "Video URL", "#8b5cf6"],
          ].map(([key, label, color]) => (
            <div className="source-status" style={s.statusRow} key={key}>
              <span style={{ ...s.statusDot, background: sourceStatus[key]?.status === "completed" ? color : "#374151" }} />
              <span style={s.statusLabel}>{label}{sourceNames[key] ? ` · ${sourceNames[key]}` : ""}{sourceStatus[key]?.detail ? ` · ${sourceStatus[key].detail}` : ""}</span>
              {sourceNames[key] && <button style={s.removeBtn} onClick={() => removeSource(key, sourceNames[key])}>×</button>}
            </div>
          ))}
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main className="rag-main" style={s.main}>
        <header className="rag-header" style={s.header}>
          <button type="button" className="rag-mobile-menu" onClick={() => setSidebarOpen(value => !value)} aria-label="Toggle upload sidebar">☰</button>
          <div className="rag-header-title-wrap">
            <span className="rag-header-eyebrow">WORKSPACE</span>
            <span className="rag-header-title" style={s.headerTitle}>RAG Assistant</span>
          </div>
          <div className="rag-header-actions">
            <span className="rag-status-badge" style={{
            ...s.headerBadge,
            background: dataLoaded ? "#10b98120" : "#37415150",
            color: dataLoaded ? "#10b981" : "#6b7280",
            borderColor: dataLoaded ? "#10b98140" : "#37415180",
          }}>
            {dataLoaded ? "● Ready" : "○ No data"}
          </span>
            <div className="rag-user-chip">
              <span className="rag-user-avatar">{(user?.full_name || "U").charAt(0).toUpperCase()}</span>
              <span className="rag-user-name">{user?.full_name || "User"}</span>
              <button type="button" className="rag-signout" onClick={logout}>Sign out</button>
            </div>
          </div>
        </header>

        {/* ── MESSAGES ── */}
        <div className="rag-chat-scroll" style={s.chatScroll}>
          {chat.length === 1 && (
            <section className="rag-welcome">
              <div className="rag-welcome-orb"><span>AI</span></div>
              <p className="rag-welcome-kicker">MULTIMODAL ASSISTANT</p>
              <h1>What would you like to understand today?</h1>
              <p>Upload documents or explore multimedia content, then ask questions grounded in your sources.</p>
              <div className="rag-prompt-grid">
                {[
                  ["Summarize this document", "pdf"],
                  ["Analyze this image", "image"],
                  ["Explain this video", "video"],
                  ["Ask anything", "chat"],
                ].map(([prompt, kind]) => (
                  <button type="button" key={kind} className="rag-prompt-card" onClick={() => setMessage(prompt)}>
                    <span>{kind === "pdf" ? "PDF" : kind === "image" ? "IMG" : kind === "video" ? "VID" : "CHAT"}</span>
                    {prompt}
                  </button>
                ))}
              </div>
            </section>
          )}
          {chat.map((msg, i) => <Bubble key={i} msg={msg} />)}

          {loading && (
            <div style={{ ...s.bubbleRow, justifyContent: "flex-start" }}>
              <div style={{ ...s.avatar, background: "linear-gradient(135deg,#6366f1,#8b5cf6)" }}>
                <Icon.Bot />
              </div>
              <div style={{ ...s.bubble, ...s.bubbleBot }}>
                <span style={s.typing}>
                  <span />
                  <span />
                  <span />
                </span>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* ── INPUT ── */}
        <div style={s.inputArea}>
          {!dataLoaded && (
            <div style={s.hint}>
              ☝️ Upload a PDF, image, or YouTube link first to enable Q&A
            </div>
          )}
          <div style={s.inputRow}>
            <textarea
              ref={inputRef}
              style={s.textarea}
              rows={1}
              placeholder={dataLoaded ? "Ask anything about your documents…" : "Upload data to start chatting…"}
              value={message}
              onChange={e => setMessage(e.target.value)}
              onKeyDown={handleKey}
            />
            <button
              style={{
                ...s.sendBtn,
                opacity: !message.trim() || loading ? 0.45 : 1,
                cursor: !message.trim() || loading ? "not-allowed" : "pointer",
              }}
              onClick={sendMessage}
              disabled={!message.trim() || loading}
            >
              {loading ? <Icon.Spinner /> : <Icon.Send />}
            </button>
          </div>
          <p style={s.footer}>
            Press <kbd style={s.kbd}>Enter</kbd> to send · <kbd style={s.kbd}>Shift+Enter</kbd> for newline
          </p>
        </div>
      </main>

      <style>{css}</style>
    </div>
  );
}

function AuthLayout({ children }) {
  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-brand">
          <span className="auth-brand-mark">M</span>
          <span>Multi-RAG</span>
        </div>
        <div className="auth-visual-copy">
          <p className="auth-kicker">INTELLIGENCE WORKSPACE</p>
          <h2>Your knowledge,<br /><span>connected.</span></h2>
          <p>Explore documents, images, audio, and video through one intelligent retrieval assistant.</p>
        </div>
        <div className="auth-orb" aria-hidden="true">
          <div className="auth-orb-core">AI</div>
          <span className="orbit-item orbit-pdf">PDF</span>
          <span className="orbit-item orbit-image">IMG</span>
          <span className="orbit-item orbit-audio">AUD</span>
          <span className="orbit-item orbit-video">VID</span>
        </div>
      </div>
      <main className="auth-form-panel">{children}</main>
      <style>{css}</style>
    </div>
  );
}

function LoginPage({ onRegister }) {
  const { login, requestError } = useAuth();
  const [values, setValues] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(values.email, values.password);
    } catch (requestErrorValue) {
      setError(requestError(requestErrorValue));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-form-card">
        <p className="auth-form-kicker">WELCOME BACK</p>
        <h1 className="auth-form-title" style={authStyles.title}>Sign in</h1>
        <p className="auth-form-subtitle" style={authStyles.muted}>Continue to your Multi-RAG workspace.</p>
        {error && <div className="auth-alert auth-alert-error" style={authStyles.error}>{error}</div>}
        <form onSubmit={submit} className="auth-form" style={authStyles.form}>
          <label className="auth-field">
            <span>Email address</span>
            <input className="auth-input" style={authStyles.input} type="email" placeholder="name@company.com" value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} required />
          </label>
          <label className="auth-field">
            <span>Password</span>
            <div className="auth-password-wrap">
              <input className="auth-input" style={authStyles.input} type={showPassword ? "text" : "password"} placeholder="Enter your password" value={values.password} onChange={event => setValues({ ...values, password: event.target.value })} required />
              <button type="button" className="auth-password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button>
            </div>
          </label>
          <button className="auth-submit" style={authStyles.button} disabled={busy}>{busy ? <><span className="auth-button-spinner" />Signing in...</> : "Sign in"}</button>
      </form>
        <p className="auth-switch">New to Multi-RAG? <button style={authStyles.link} onClick={onRegister}>Create an account</button></p>
      </div>
    </AuthLayout>
  );
}

function RegisterPage({ onLogin }) {
  const { register, requestError } = useAuth();
  const [values, setValues] = useState({ full_name: "", email: "", password: "", confirm_password: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (values.password !== values.confirm_password) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await register(values);
      setMessage(response.message);
    } catch (requestErrorValue) {
      setError(requestError(requestErrorValue));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-form-card auth-register-card">
        <p className="auth-form-kicker">GET STARTED</p>
        <h1 className="auth-form-title" style={authStyles.title}>Create account</h1>
        <p className="auth-form-subtitle" style={authStyles.muted}>Build your private multimodal knowledge workspace.</p>
        {error && <div className="auth-alert auth-alert-error" style={authStyles.error}>{error}</div>}
        {message && <div className="auth-alert auth-alert-success" style={authStyles.success}>{message}</div>}
        <form onSubmit={submit} className="auth-form" style={authStyles.form}>
          <label className="auth-field">
            <span>Full name</span>
            <input className="auth-input" style={authStyles.input} placeholder="Your name" value={values.full_name} onChange={event => setValues({ ...values, full_name: event.target.value })} required minLength={2} />
          </label>
          <label className="auth-field">
            <span>Email address</span>
            <input className="auth-input" style={authStyles.input} type="email" placeholder="name@company.com" value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} required />
          </label>
          <label className="auth-field">
            <span>Password</span>
            <div className="auth-password-wrap">
              <input className="auth-input" style={authStyles.input} type={showPassword ? "text" : "password"} placeholder="12+ chars, upper/lower/number/symbol" value={values.password} onChange={event => setValues({ ...values, password: event.target.value })} required />
              <button type="button" className="auth-password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide passwords" : "Show passwords"}>{showPassword ? "Hide" : "Show"}</button>
            </div>
          </label>
          <label className="auth-field">
            <span>Confirm password</span>
            <input className="auth-input" style={authStyles.input} type={showPassword ? "text" : "password"} placeholder="Repeat your password" value={values.confirm_password} onChange={event => setValues({ ...values, confirm_password: event.target.value })} required />
          </label>
          <button className="auth-submit" style={authStyles.button} disabled={busy}>{busy ? <><span className="auth-button-spinner" />Creating account...</> : "Create account"}</button>
      </form>
        <p className="auth-switch">Already have an account? <button style={authStyles.link} onClick={onLogin}>Sign in</button></p>
      </div>
    </AuthLayout>
  );
}

function AuthenticatedShell() {
  return (
    <div style={{ minHeight: "100vh", background: "#0d0f14" }}>
      <ChatbotPage />
    </div>
  );
}

function AuthShell() {
  const [page, setPage] = useState(window.location.pathname === "/register" ? "register" : "login");
  const { user, loading } = useAuth();
  if (loading) return <AuthLayout><p style={authStyles.muted}>Loading session...</p></AuthLayout>;
  if (user) return <AuthenticatedShell />;
  return page === "register"
    ? <RegisterPage onLogin={() => setPage("login")} />
    : <LoginPage onRegister={() => setPage("register")} />;
}

export default function App() {
  return <AuthProvider><AuthShell /></AuthProvider>;
}

const authStyles = {
  title: { color: "#f1f5f9", fontSize: "24px", margin: "0 0 8px" },
  muted: { color: "#94a3b8", fontSize: "12px", lineHeight: 1.6 },
  form: { display: "flex", flexDirection: "column", gap: "12px", marginTop: "22px" },
  input: { background: "#1e2130", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "8px", padding: "12px", color: "#e2e8f0", font: "13px 'IBM Plex Mono', monospace" },
  button: { background: "linear-gradient(135deg,#6366f1,#8b5cf6)", border: "none", borderRadius: "8px", padding: "11px 14px", color: "#fff", cursor: "pointer", fontWeight: 600 },
  danger: { background: "#7f1d1d", border: "1px solid #991b1b", borderRadius: "8px", padding: "11px 14px", color: "#fecaca", cursor: "pointer" },
  link: { background: "transparent", border: "none", color: "#a5b4fc", cursor: "pointer", padding: "10px 0", font: "12px 'IBM Plex Mono', monospace" },
  error: { marginTop: "16px", padding: "10px", borderRadius: "8px", background: "#450a0a", color: "#fca5a5", fontSize: "12px" },
  success: { marginTop: "16px", padding: "10px", borderRadius: "8px", background: "#064e3b", color: "#6ee7b7", fontSize: "12px" },
};

// ─── STYLES ───────────────────────────────────────────────────────────────────
const s = {
  page: {
    display: "flex",
    height: "100vh",
    background: "#0d0f14",
    fontFamily: "'IBM Plex Mono', 'Fira Code', monospace",
    color: "#e2e8f0",
    overflow: "hidden",
  },
  sidebar: {
    width: "260px",
    minWidth: "260px",
    background: "#111318",
    borderRight: "1px solid rgba(255,255,255,0.06)",
    padding: "28px 20px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    overflowY: "auto",
  },
  logo: { display: "flex", alignItems: "center", gap: "12px", marginBottom: "24px" },
  logoIcon: { fontSize: "28px" },
  logoText: { fontSize: "15px", fontWeight: "700", lineHeight: "1.2", color: "#f1f5f9", letterSpacing: "-0.3px" },
  logoSub: { fontSize: "11px", fontWeight: "400", color: "#6366f1", letterSpacing: "1px" },
  sideLabel: { fontSize: "10px", fontWeight: "700", letterSpacing: "1.5px", color: "#475569", margin: "12px 0 4px" },
  uploadBtn: {
    display: "flex", alignItems: "center", padding: "10px 14px",
    border: "1px solid", borderRadius: "8px", cursor: "pointer",
    fontFamily: "inherit", fontSize: "13px", fontWeight: "500",
    transition: "all 0.2s", marginBottom: "4px",
  },
  ytBox: { display: "flex", flexDirection: "column", gap: "8px" },
  ytInput: {
    background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: "8px", padding: "9px 12px", color: "#e2e8f0",
    fontSize: "12px", fontFamily: "inherit", outline: "none",
  },
  ytBtn: {
    display: "flex", alignItems: "center", justifyContent: "center", gap: "8px",
    background: "linear-gradient(135deg,#ef4444,#dc2626)", border: "none",
    borderRadius: "8px", padding: "9px", color: "#fff",
    fontFamily: "inherit", fontSize: "12px", fontWeight: "600",
    cursor: "pointer", transition: "opacity 0.2s",
  },
  statusCard: {
    marginTop: "auto", background: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.06)", borderRadius: "10px", padding: "14px",
  },
  statusTitle: { fontSize: "11px", fontWeight: "600", color: "#475569", margin: "0 0 10px", letterSpacing: "0.5px" },
  statusRow: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" },
  statusDot: { width: "8px", height: "8px", borderRadius: "50%", transition: "background 0.3s" },
  statusLabel: { fontSize: "12px", color: "#94a3b8" },
  removeBtn: { marginLeft: "auto", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", fontSize: "16px", lineHeight: 1 },
  main: { flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" },
  header: {
    padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.06)",
    display: "flex", alignItems: "center", gap: "12px", background: "#0d0f14",
  },
  headerTitle: { fontSize: "15px", fontWeight: "600", color: "#f1f5f9" },
  headerBadge: {
    fontSize: "11px", fontWeight: "600", padding: "3px 10px",
    borderRadius: "20px", border: "1px solid", letterSpacing: "0.3px",
  },
  chatScroll: {
    flex: 1, overflowY: "auto", padding: "20px 24px",
    display: "flex", flexDirection: "column", gap: "4px",
  },
  bubbleRow: { display: "flex", alignItems: "flex-end", gap: "10px", marginBottom: "12px" },
  avatar: {
    width: "30px", height: "30px", minWidth: "30px", borderRadius: "8px",
    display: "flex", alignItems: "center", justifyContent: "center", color: "#fff",
  },
  bubble: { maxWidth: "70%", padding: "12px 16px", borderRadius: "14px", lineHeight: "1.6", fontSize: "14px" },
  bubbleUser: { background: "linear-gradient(135deg,#6366f1,#8b5cf6)", color: "#fff", borderBottomRightRadius: "4px" },
  bubbleBot: { background: "#1e2130", color: "#e2e8f0", border: "1px solid rgba(255,255,255,0.06)", borderBottomLeftRadius: "4px" },
  bubbleText: { display: "block", whiteSpace: "pre-wrap", wordBreak: "break-word" },
  bubbleTime: { display: "block", fontSize: "10px", opacity: 0.4, marginTop: "4px" },
  systemMsg: {
    display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "#64748b",
    padding: "6px 12px", margin: "4px 0", background: "rgba(255,255,255,0.02)",
    borderRadius: "8px", borderLeft: "2px solid #334155",
  },
  systemDot: { width: "6px", height: "6px", borderRadius: "50%", background: "#475569", flexShrink: 0 },
  typing: { display: "flex", gap: "4px", alignItems: "center", padding: "2px 0" },
  inputArea: { padding: "16px 24px 20px", borderTop: "1px solid rgba(255,255,255,0.06)", background: "#0d0f14" },
  hint: {
    fontSize: "12px", color: "#f59e0b", background: "#f59e0b10",
    border: "1px solid #f59e0b30", borderRadius: "8px", padding: "8px 12px", marginBottom: "10px",
  },
  inputRow: { display: "flex", gap: "10px", alignItems: "flex-end" },
  textarea: {
    flex: 1, background: "#1e2130", border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: "12px", padding: "12px 16px", color: "#e2e8f0", fontSize: "14px",
    fontFamily: "inherit", outline: "none", resize: "none", lineHeight: "1.5",
    minHeight: "46px", maxHeight: "140px", overflowY: "auto",
  },
  sendBtn: {
    width: "46px", height: "46px", minWidth: "46px",
    background: "linear-gradient(135deg,#6366f1,#8b5cf6)", border: "none",
    borderRadius: "12px", color: "#fff", cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", transition: "opacity 0.2s",
  },
  footer: { fontSize: "11px", color: "#374151", margin: "8px 0 0" },
  kbd: {
    background: "#1e2130", border: "1px solid #374151", borderRadius: "4px",
    padding: "1px 5px", fontSize: "10px", color: "#6b7280", fontFamily: "inherit",
  },
  toastContainer: { position: "fixed", top: "20px", right: "20px", zIndex: 1000, display: "flex", flexDirection: "column", gap: "8px" },
  toast: {
    padding: "10px 16px", borderRadius: "10px", fontSize: "13px", fontWeight: "500",
    fontFamily: "'IBM Plex Mono', monospace", boxShadow: "0 4px 20px rgba(0,0,0,0.4)", animation: "slideIn 0.2s ease",
  },
  toast_success: { background: "#064e3b", color: "#6ee7b7", border: "1px solid #065f46" },
  toast_error:   { background: "#450a0a", color: "#fca5a5", border: "1px solid #7f1d1d" },
  toast_info:    { background: "#1e1b4b", color: "#a5b4fc", border: "1px solid #312e81" },
};

const css = `
  @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0d0f14; }
  ::-webkit-scrollbar { width: 4px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: #334155; border-radius: 2px; }
  textarea:focus, input:focus {
    border-color: rgba(99,102,241,0.5) !important;
    box-shadow: 0 0 0 3px rgba(99,102,241,0.1);
  }
  @keyframes slideIn {
    from { opacity: 0; transform: translateX(20px); }
    to   { opacity: 1; transform: translateX(0); }
  }
  @keyframes bounce {
    0%, 80%, 100% { transform: translateY(0); }
    40% { transform: translateY(-6px); }
  }
  div[style*="typing"] span:nth-child(1) { animation-delay: 0s; width:7px; height:7px; background:#6366f1; border-radius:50%; display:inline-block; animation: bounce 1.2s 0s infinite; }
  div[style*="typing"] span:nth-child(2) { animation-delay: 0.15s; width:7px; height:7px; background:#6366f1; border-radius:50%; display:inline-block; animation: bounce 1.2s 0.15s infinite; }
  div[style*="typing"] span:nth-child(3) { animation-delay: 0.3s; width:7px; height:7px; background:#6366f1; border-radius:50%; display:inline-block; animation: bounce 1.2s 0.3s infinite; }
`;