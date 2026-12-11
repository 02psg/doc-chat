import { config } from "../config.js";

// nomic-embed-text was trained with these task prefixes; leaving them out hurts retrieval noticeably
const PREFIX = { document: "search_document: ", query: "search_query: " };

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${config.ollamaUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Ollama ${path} failed: ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

export async function embed(texts: string[], kind: "document" | "query"): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 32) {
    const batch = texts.slice(i, i + 32).map((t) => PREFIX[kind] + t);
    const { embeddings } = await post<{ embeddings: number[][] }>("/api/embed", {
      model: config.embedModel,
      input: batch,
    });
    out.push(...embeddings);
  }
  return out;
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function chat(messages: ChatMessage[], format?: object): Promise<string> {
  const { message } = await post<{ message: { content: string } }>("/api/chat", {
    model: config.llmModel,
    messages,
    stream: false,
    format,
    options: { temperature: 0, num_ctx: 8192 },
  });
  return message.content;
}

export async function warmUp() {
  try {
    await Promise.all([embed(["warm up"], "query"), chat([{ role: "user", content: "ok" }])]);
    console.log("models loaded");
  } catch (err) {
    console.warn("could not reach Ollama yet:", (err as Error).message);
  }
}
