function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env var ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000",
  ollamaUrl: process.env.OLLAMA_URL ?? "http://localhost:11434",
  llmModel: process.env.LLM_MODEL ?? "qwen2.5:7b",
  embedModel: process.env.EMBED_MODEL ?? "nomic-embed-text",
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 25),
  // cosine similarity below this means "not in your documents"
  minScore: Number(process.env.MIN_SCORE ?? 0.55),
  // turn on when serving over HTTPS
  secureCookies: process.env.COOKIE_SECURE === "true",
};
