export type User = { id: string; email: string };

export type DocumentItem = {
  id: string;
  name: string;
  version: number;
  is_active: boolean;
  status: "processing" | "ready" | "failed";
  error: string | null;
  page_count: number | null;
  chunk_count: number;
  has_ai_instructions: boolean;
  created_at: string;
};

export type Citation = { n: number; documentId: string; name: string; version: number; page: number; quote: string };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  status?: "answered" | "not_found" | "unverified" | "greeting";
  created_at: string;
};

export type Chat = { id: string; title: string | null; created_at: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: isForm ? init.headers : { "Content-Type": "application/json", ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Request failed");
  return data as T;
}
