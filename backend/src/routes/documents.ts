import { Router } from "express";
import multer from "multer";
import path from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { config } from "../config.js";
import { requireAuth } from "../auth.js";
import * as docs from "../repo/documents.js";
import { enqueueIngest } from "../ingest/pipeline.js";
import { summarizeDocument } from "../rag/summary.js";

const ALLOWED = [".pdf", ".txt", ".md"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
});

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
documentsRouter.param("id", (_req, res, next, id) => {
  if (!UUID.test(id)) return res.status(404).json({ error: "Document not found" });
  next();
});

documentsRouter.get("/", async (req, res) => {
  res.json({ documents: await docs.listDocuments(req.userId!) });
});

documentsRouter.post("/", upload.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: "No file uploaded" });

  // multer gives latin1-decoded names; re-decode so non-ASCII file names survive
  const name = Buffer.from(path.basename(file.originalname), "latin1")
    .toString("utf8")
    .replace(/[\u0000-\u001f]/g, "")
    .slice(0, 200);
  const ext = path.extname(name).toLowerCase();
  if (!ALLOWED.includes(ext)) {
    return res.status(400).json({ error: `Unsupported file type. Upload ${ALLOWED.join(", ")}` });
  }
  if (ext === ".pdf" && file.buffer.subarray(0, 5).toString() !== "%PDF-") {
    return res.status(400).json({ error: "This file is not a valid PDF" });
  }

  const doc = await docs.createVersion(req.userId!, name);
  const dir = path.resolve(config.uploadDir, req.userId!);
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${doc.id}${ext}`);
  await writeFile(filePath, file.buffer);
  await docs.setFilePath(req.userId!, doc.id, filePath);

  enqueueIngest(req.userId!, { ...doc, file_path: filePath });
  const { file_path: _path, ...safe } = doc;
  res.status(202).json({ document: safe });
});

documentsRouter.get("/:id/file", async (req, res) => {
  const doc = await docs.getDocument(req.userId!, req.params.id);
  if (!doc?.file_path) return res.status(404).json({ error: "Document not found" });
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type(doc.name.endsWith(".pdf") ? "application/pdf" : "text/plain");
  res.sendFile(doc.file_path);
});

documentsRouter.get("/:id/summary", async (req, res) => {
  const doc = await docs.getDocument(req.userId!, req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (doc.status !== "ready") return res.status(409).json({ error: "This document is still being processed" });
  const summary = await summarizeDocument(req.userId!, doc.id);
  res.json({ summary });
});

documentsRouter.delete("/:id", async (req, res) => {
  const files = await docs.deleteDocument(req.userId!, req.params.id);
  if (!files) return res.status(404).json({ error: "Document not found" });
  await Promise.all(files.map((f) => rm(f, { force: true })));
  res.json({ ok: true });
});
