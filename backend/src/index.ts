import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { config } from "./config.js";
import { pool } from "./db.js";
import { migrate } from "./migrate.js";
import { authRouter } from "./auth.js";
import { documentsRouter } from "./routes/documents.js";
import { chatsRouter } from "./routes/chats.js";
import { failInterruptedJobs } from "./repo/documents.js";
import { warmUp } from "./ai/ollama.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: config.frontendOrigin, credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/api/health", async (_req, res) => {
  const r = await pool.query("select 1 as ok");
  res.json({ status: "ok", db: r.rows[0].ok === 1 });
});

app.use("/api/auth", authRouter);
app.use("/api/documents", documentsRouter);
app.use("/api/chats", chatsRouter);

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: `File is too large (max ${config.maxUploadMb} MB)` });
  }
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.expose ? err.message : "Something went wrong" });
};
app.use(onError);

migrate()
  .then(failInterruptedJobs)
  .then(() => {
    app.listen(config.port, () => console.log(`API on http://localhost:${config.port}`));
    warmUp();
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
