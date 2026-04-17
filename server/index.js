const express = require("express");
const axios = require("axios");
const multer = require("multer");
const fs = require("fs");
const FormData = require("form-data");
const cors = require("cors");  // ✅ FIX: Add CORS
 
const app = express();
 
// ✅ FIX 1: Enable CORS so React (port 5173) can call Node (port 5000)
app.use(cors({
  origin: ["http://localhost:5173", "http://127.0.0.1:5173"],
  methods: ["GET", "POST"],
}));
 
app.use(express.json());
 
// ✅ FIX 2: Store files in memory with original name info
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
});
 
const FLASK_BASE = "http://127.0.0.1:8000";
 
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
      { timeout: 60000 }  // 60s timeout for LLM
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
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
 
  const filePath = req.file.path;
 
  try {
    const form = new FormData();
    // ✅ FIX 3: Pass original filename so Flask can validate extension
    form.append("file", fs.createReadStream(filePath), {
      filename: req.file.originalname,
      contentType: req.file.mimetype,
    });
 
    const r = await axios.post(`${FLASK_BASE}/upload-pdf`, form, {
      headers: form.getHeaders(),
      timeout: 120000,  // 2 min for large PDFs
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });
 
    res.json(r.data);
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.error("PDF ERROR:", detail);
    res.status(500).json({ error: "PDF upload failed", detail });
  } finally {
    // ✅ FIX 4: Always clean up temp file
    fs.unlink(filePath, () => {});
  }
});
 
// ─── IMAGE UPLOAD ─────────────────────────────────────────────────────────────
app.post("/upload-image", upload.single("file"), async (req, res) => {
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
 
    const r = await axios.post(`${FLASK_BASE}/upload-image`, form, {
      headers: form.getHeaders(),
      timeout: 60000,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });
 
    res.json(r.data);
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.error("IMAGE ERROR:", detail);
    res.status(500).json({ error: "Image upload failed", detail });
  } finally {
    fs.unlink(filePath, () => {});
  }
});
 
// ─── YOUTUBE ──────────────────────────────────────────────────────────────────
app.post("/youtube", async (req, res) => {
  const { url } = req.body;
  if (!url || !url.trim()) {
    return res.status(400).json({ error: "No URL provided" });
  }
 
  try {
    const r = await axios.post(
      `${FLASK_BASE}/youtube`,
      { url },
      { timeout: 300000 }  // 5 min for long videos
    );
    res.json(r.data);
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.error("YT ERROR:", detail);
    res.status(500).json({ error: "YouTube processing failed", detail });
  }
});
 
// ─── START ────────────────────────────────────────────────────────────────────
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`✅ Node proxy running on http://localhost:${PORT}`);
  console.log(`   → Forwarding requests to Flask on ${FLASK_BASE}`);
});