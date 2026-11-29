const express = require("express");
const axios = require("axios");
const multer = require("multer");
const fs = require("fs");
const FormData = require("form-data");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
 
const app = express();
 
// ✅ FIX 1: Enable CORS so React (port 5173) can call Node (port 5000)
app.use(cors({
  origin: ["http://localhost:5173", "http://127.0.0.1:5173"],
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));

app.use(helmet());
app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
}));
 
// ✅ FIX 2: Store files in memory with original name info
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 500 * 1024 * 1024 },
});
 
const FLASK_BASE = "http://127.0.0.1:8000";

function forwardedHeaders(req) {
  const headers = {};
  if (req.headers.cookie) headers.cookie = req.headers.cookie;
  if (req.headers["x-csrf-token"]) headers["x-csrf-token"] = req.headers["x-csrf-token"];
  return headers;
}

function upstreamError(res, label, err) {
  const detail = err.response?.data || err.message;
  console.error(`${label} ERROR:`, detail);
  res.status(err.response?.status || 500).json({ error: `${label} failed`, detail });
}

function forwardResponse(res, response) {
  if (response.headers["set-cookie"]) {
    res.setHeader("set-cookie", response.headers["set-cookie"]);
  }
  res.status(response.status).json(response.data);
}

async function forwardUpload(req, res, upstreamPath, label, timeout = 600000) {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const filePath = req.file.path;
  try {
    const form = new FormData();
    form.append("file", fs.createReadStream(filePath), {
      filename: req.file.originalname,
      contentType: req.file.mimetype,
    });
    const response = await axios.post(`${FLASK_BASE}${upstreamPath}`, form, {
      headers: { ...form.getHeaders(), ...forwardedHeaders(req) },
      timeout,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      validateStatus: () => true,
    });
    forwardResponse(res, response);
  } catch (err) {
    upstreamError(res, label, err);
  } finally {
    fs.unlink(filePath, () => {});
  }
}

async function forwardJson(req, res, upstreamPath, label, timeout = 600000) {
  try {
    const response = await axios.post(`${FLASK_BASE}${upstreamPath}`, req.body, {
      headers: forwardedHeaders(req),
      timeout,
      validateStatus: () => true,
    });
    forwardResponse(res, response);
  } catch (err) {
    upstreamError(res, label, err);
  }
}

async function forwardMethod(req, res, method, upstreamPath, label) {
  try {
    const response = await axios({
      method,
      url: `${FLASK_BASE}${upstreamPath}`,
      data: ["POST", "PATCH", "PUT"].includes(method) ? req.body : undefined,
      headers: forwardedHeaders(req),
      timeout: 60000,
      validateStatus: () => true,
    });
    forwardResponse(res, response);
  } catch (err) {
    upstreamError(res, label, err);
  }
}
 
// ─── HEALTH CHECK ─────────────────────────────────────────────────────────────
app.get("/health", async (req, res) => {
  try {
    const r = await axios.get(`${FLASK_BASE}/health`, { timeout: 3000 });
    res.json({ node: "ok", flask: r.data });
  } catch {
    res.json({ node: "ok", flask: "unreachable" });
  }
});
 
// ─── CHAT ─────────────────────────────────────────────────────────────────────
app.post("/chat", async (req, res) => {
  const { message } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: "Empty message" });
  }
 
  try {
    const r = await axios.post(
      `${FLASK_BASE}/chat`,
      { message },
      { headers: forwardedHeaders(req), timeout: 60000 }  // 60s timeout for LLM
    );
    res.json(r.data);
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.error("CHAT ERROR:", detail);
    res.status(500).json({ error: "Chat failed", detail });
  }
});
 
// ─── PDF UPLOAD ───────────────────────────────────────────────────────────────
app.post("/upload-pdf", upload.single("file"), async (req, res) => {
  await forwardUpload(req, res, "/upload-pdf", "PDF", 300000);
});
 
// ─── IMAGE UPLOAD ─────────────────────────────────────────────────────────────
app.post("/upload-image", upload.single("file"), async (req, res) => {
  await forwardUpload(req, res, "/upload-image", "Image", 120000);
});

app.post("/upload-audio", upload.single("file"), async (req, res) => {
  await forwardUpload(req, res, "/upload-audio", "Audio");
});

app.post("/upload-video", upload.single("file"), async (req, res) => {
  await forwardUpload(req, res, "/upload-video", "Video");
});
 
// ─── YOUTUBE ──────────────────────────────────────────────────────────────────
app.post("/youtube", async (req, res) => {
  const { url } = req.body;
  if (!url || !url.trim()) {
    return res.status(400).json({ error: "No URL provided" });
  }
 
  await forwardJson(req, res, "/youtube", "YouTube");
});

app.post("/audio-url", async (req, res) => {
  await forwardJson(req, res, "/audio-url", "Audio URL");
});

app.post("/video-url", async (req, res) => {
  await forwardJson(req, res, "/video-url", "Video URL");
});

app.get("/processing-status/:jobId", async (req, res) => {
  try {
    const response = await axios.get(`${FLASK_BASE}/processing-status/${encodeURIComponent(req.params.jobId)}`, {
      headers: forwardedHeaders(req),
      timeout: 10000,
      validateStatus: () => true,
    });
    forwardResponse(res, response);
  } catch (err) {
    upstreamError(res, "Processing status", err);
  }
});

app.post("/remove-source", async (req, res) => {
  try {
    const response = await axios.post(`${FLASK_BASE}/remove-source`, req.body, {
      headers: forwardedHeaders(req),
      timeout: 30000,
      validateStatus: () => true,
    });
    forwardResponse(res, response);
  } catch (err) {
    upstreamError(res, "Remove source", err);
  }
});

// ─── AUTHENTICATION / USER FORWARDING ──────────────────────────────────────
app.get("/api/auth/csrf", (req, res) => forwardMethod(req, res, "GET", "/api/auth/csrf", "CSRF"));
app.post("/api/auth/register", (req, res) => forwardMethod(req, res, "POST", "/api/auth/register", "Registration"));
app.post("/api/auth/login", (req, res) => forwardMethod(req, res, "POST", "/api/auth/login", "Login"));
app.post("/api/auth/logout", (req, res) => forwardMethod(req, res, "POST", "/api/auth/logout", "Logout"));
app.post("/api/auth/refresh", (req, res) => forwardMethod(req, res, "POST", "/api/auth/refresh", "Refresh"));
app.get("/api/auth/me", (req, res) => forwardMethod(req, res, "GET", "/api/auth/me", "Session"));
app.post("/api/auth/forgot-password", (req, res) => forwardMethod(req, res, "POST", "/api/auth/forgot-password", "Password reset"));
app.post("/api/auth/reset-password", (req, res) => forwardMethod(req, res, "POST", "/api/auth/reset-password", "Password reset"));

app.get("/api/user/profile", (req, res) => forwardMethod(req, res, "GET", "/api/user/profile", "Profile"));
app.patch("/api/user/profile", (req, res) => forwardMethod(req, res, "PATCH", "/api/user/profile", "Profile"));
app.post("/api/user/change-password", (req, res) => forwardMethod(req, res, "POST", "/api/user/change-password", "Password change"));

 
// ─── START ────────────────────────────────────────────────────────────────────
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`✅ Node proxy running on http://localhost:${PORT}`);
  console.log(`   → Forwarding requests to Flask on ${FLASK_BASE}`);
});