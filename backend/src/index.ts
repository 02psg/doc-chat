import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { pool } from "./db.js";
import { migrate } from "./migrate.js";

const app = express();
app.use(cors({ origin: process.env.FRONTEND_ORIGIN, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.get("/api/health", async (_req, res) => {
  const r = await pool.query("select 1 as ok");
  res.json({ status: "ok", db: r.rows[0].ok === 1 });
});

const port = Number(process.env.PORT ?? 4000);
migrate()
  .then(() => app.listen(port, () => console.log(`API on http://localhost:${port}`)))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
