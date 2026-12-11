import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { config } from "./config.js";
import { pool } from "./db.js";

const COOKIE = "session";
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function setSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d" });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Not signed in" });
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    req.userId = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: "Session expired, please sign in again" });
  }
}

export const authRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

authRouter.post("/signup", limiter, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
  const { email, password } = parsed.data;

  const hash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await pool.query(
      "insert into users (email, password_hash) values ($1, $2) returning id, email",
      [email, hash],
    );
    setSession(res, rows[0].id);
    res.status(201).json({ user: rows[0] });
  } catch (err: any) {
    if (err.code === "23505") return res.status(409).json({ error: "An account with this email already exists" });
    throw err;
  }
});

authRouter.post("/login", limiter, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid email or password" });
  const { email, password } = parsed.data;

  const { rows } = await pool.query("select id, email, password_hash from users where email = $1", [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  setSession(res, user.id);
  res.json({ user: { id: user.id, email: user.email } });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const { rows } = await pool.query("select id, email from users where id = $1", [req.userId]);
  if (!rows[0]) return res.status(401).json({ error: "Not signed in" });
  res.json({ user: rows[0] });
});
