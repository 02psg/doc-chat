"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { api, ApiError, type Chat, type DocumentItem, type User } from "@/lib/api";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const loadDocuments = useCallback(async () => {
    const r = await api<{ documents: DocumentItem[] }>("/documents");
    setDocuments(r.documents);
  }, []);

  const loadChats = useCallback(async () => {
    const r = await api<{ chats: Chat[] }>("/chats");
    setChats(r.chats);
    return r.chats;
  }, []);

  const started = useRef(false);
  useEffect(() => {
    // dev mode runs effects twice; without this guard we'd create two empty chats
    if (started.current) return;
    started.current = true;
    api<{ user: User }>("/auth/me")
      .then(async ({ user }) => {
        setUser(user);
        await loadDocuments();
        const existing = await loadChats();
        if (existing[0]) setChatId(existing[0].id);
        else newChat();
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep polling while anything is still being processed
  useEffect(() => {
    if (!documents.some((d) => d.status === "processing")) return;
    const t = setInterval(loadDocuments, 2000);
    return () => clearInterval(t);
  }, [documents, loadDocuments]);

  async function newChat() {
    const empty = chats.find((c) => !c.title);
    if (empty) return setChatId(empty.id);
    const { chat } = await api<{ chat: Chat }>("/chats", { method: "POST" });
    setChats((c) => [chat, ...c]);
    setChatId(chat.id);
  }

  async function deleteChat(id: string) {
    await api(`/chats/${id}`, { method: "DELETE" });
    const rest = await loadChats();
    if (id === chatId) setChatId(rest[0]?.id ?? null);
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!user) return <main className="flex flex-1 items-center justify-center text-sm text-slate-400">Loading...</main>;

  return (
    <main className="flex h-screen bg-slate-50">
      <aside className="flex w-80 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <span className="font-semibold text-slate-900">Doc Chat</span>
          <button onClick={logout} className="text-xs text-slate-500 hover:text-slate-800" title={user.email}>
            Sign out
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-[3] border-b border-slate-200">
            <DocumentsPanel
              documents={documents}
              onChange={() => {
                loadDocuments();
                setReload((n) => n + 1);
              }}
            />
          </div>

          <section className="flex min-h-0 flex-[2] flex-col">
            <div className="flex items-center justify-between px-4 pb-2 pt-4">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Chats</h2>
              <button onClick={newChat} className="text-xs font-medium text-indigo-600 hover:underline">
                New chat
              </button>
            </div>
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
              {chats.map((c) => (
                <li key={c.id} className={`group flex items-center rounded-md ${c.id === chatId ? "bg-indigo-50" : "hover:bg-slate-100"}`}>
                  <button onClick={() => setChatId(c.id)} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm text-slate-700">
                    {c.title ?? "New chat"}
                  </button>
                  <button
                    onClick={() => deleteChat(c.id)}
                    className="hidden px-2 text-xs text-slate-400 hover:text-red-600 group-hover:block"
                    aria-label="Delete chat"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </aside>

      <ChatPanel
        key={`${chatId}-${reload}`}
        chatId={chatId}
        hasDocuments={documents.some((d) => d.status === "ready")}
        onTitle={loadChats}
      />
    </main>
  );
}
