"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Citation, type Message } from "@/lib/api";

export function ChatPanel({ chatId, hasDocuments, onTitle }: { chatId: string | null; hasDocuments: boolean; onTitle: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  // the parent remounts this component per chat, so there is no stale state to clear here
  useEffect(() => {
    if (!chatId) return;
    api<{ messages: Message[] }>(`/chats/${chatId}/messages`).then((r) => setMessages(r.messages));
  }, [chatId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || !chatId || busy) return;
    setBusy(true);
    setError("");
    setQuestion("");
    const pending: Message = { id: "pending", role: "user", content: q, citations: [], created_at: "" };
    setMessages((m) => [...m, pending]);
    try {
      const r = await api<{ userMessage: Message; assistantMessage: Message }>(`/chats/${chatId}/messages`, {
        method: "POST",
        body: JSON.stringify({ question: q }),
      });
      setMessages((m) => [...m.filter((x) => x.id !== "pending"), r.userMessage, r.assistantMessage]);
      if (messages.length === 0) onTitle();
    } catch (err) {
      setMessages((m) => m.filter((x) => x.id !== "pending"));
      setQuestion(q);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
          {!messages.length && (
            <div className="py-16 text-center text-slate-500">
              <p className="text-lg font-medium text-slate-700">Ask a question about your documents</p>
              <p className="mt-2 text-sm">
                {hasDocuments
                  ? "Answers come only from your files, with the page each fact came from. If the answer isn't there, it will say so."
                  : "Upload a document on the left first."}
              </p>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2 text-sm text-white">{m.content}</p>
              </div>
            ) : (
              <AssistantMessage key={m.id} message={m} />
            ),
          )}
          {busy && <p className="text-sm text-slate-400">Searching your documents...</p>}
          <div ref={bottom} />
        </div>
      </div>

      <form onSubmit={ask} className="border-t border-slate-200 bg-white p-4">
        <div className="mx-auto flex max-w-3xl gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={hasDocuments ? "e.g. What is the notice period?" : "Upload a document first"}
            disabled={!chatId || busy}
            maxLength={2000}
            className="flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 disabled:bg-slate-50"
          />
          <button
            disabled={!chatId || busy || !question.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Ask
          </button>
        </div>
        {error && <p className="mx-auto mt-2 max-w-3xl text-sm text-red-600">{error}</p>}
      </form>
    </section>
  );
}

function AssistantMessage({ message }: { message: Message }) {
  const notFound = message.citations.length === 0;
  const unverified = message.status === "unverified" || message.content.startsWith("I found passages that look related");
  return (
    <div className="space-y-2">
      <p
        className={`whitespace-pre-wrap rounded-2xl rounded-bl-sm px-4 py-3 text-sm ${
          unverified ? "bg-amber-50 text-amber-900" : notFound ? "bg-slate-100 text-slate-600" : "bg-white text-slate-800 shadow-sm ring-1 ring-slate-200"
        }`}
      >
        {message.content}
      </p>
      {message.citations.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">{unverified ? "Closest passages" : "Sources"}</p>
          {message.citations.map((c) => (
            <SourceCard key={`${c.n}-${c.documentId}`} citation={c} />
          ))}
        </div>
      )}
    </div>
  );
}

function SourceCard({ citation: c }: { citation: Citation }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-slate-200 bg-white text-xs">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-700">{c.n}</span>
        <span className="truncate font-medium text-slate-700">{c.name}</span>
        <span className="shrink-0 text-slate-400">v{c.version} · page {c.page}</span>
        <span className="ml-auto text-slate-400">{open ? "Hide" : "Show quote"}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-100 px-3 py-2">
          <blockquote className="whitespace-pre-wrap border-l-2 border-indigo-200 pl-2 font-mono text-[11px] text-slate-600">{c.quote}</blockquote>
          <a href={`/api/documents/${c.documentId}/file#page=${c.page}`} target="_blank" className="inline-block font-medium text-indigo-600 hover:underline">
            Open page {c.page}
          </a>
        </div>
      )}
    </div>
  );
}
