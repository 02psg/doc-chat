"use client";

import { useRef, useState } from "react";
import { api, type DocumentItem } from "@/lib/api";

type Summary = { summary: string; topics: string[]; containsInstructionsToAI: boolean; partial: boolean };

export function DocumentsPanel({ documents, onChange }: { documents: DocumentItem[]; onChange: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [summary, setSummary] = useState<{ doc: DocumentItem; data?: Summary; error?: string } | null>(null);

  // one row per document name: the newest version, which is either live or still processing
  const latest = Object.values(
    documents.reduce<Record<string, DocumentItem>>((acc, d) => {
      if (!acc[d.name] || d.version > acc[d.name]!.version) acc[d.name] = d;
      return acc;
    }, {}),
  );

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const replacing = latest.some((d) => d.name === file.name);
        if (replacing && !confirm(`"${file.name}" already exists. Replace it with this new version?`)) continue;
        const form = new FormData();
        form.append("file", file);
        await api("/documents", { method: "POST", body: form });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
      onChange();
    }
  }

  async function remove(doc: DocumentItem) {
    if (!confirm(`Delete "${doc.name}"? The file, all its versions and any answers based on it will be permanently removed.`)) return;
    await api(`/documents/${doc.id}`, { method: "DELETE" });
    onChange();
  }

  async function summarize(doc: DocumentItem) {
    setSummary({ doc });
    try {
      const { summary } = await api<{ summary: Summary }>(`/documents/${doc.id}/summary`);
      setSummary({ doc, data: summary });
    } catch (err) {
      setSummary({ doc, error: (err as Error).message });
    }
  }

  return (
    <section className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Documents</h2>
        <button
          onClick={() => input.current?.click()}
          disabled={uploading}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {uploading ? "Uploading..." : "Upload"}
        </button>
        <input
          ref={input}
          type="file"
          accept=".pdf,.txt,.md"
          multiple
          hidden
          onChange={(e) => upload(e.target.files)}
        />
      </div>
      {error && <p className="mx-4 mb-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{error}</p>}

      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-4">
        {!latest.length && (
          <li className="px-2 py-6 text-center text-xs text-slate-400">Upload a PDF, TXT or Markdown file to get started.</li>
        )}
        {latest.map((d) => (
          <li key={d.id} className="rounded-lg px-2 py-2 hover:bg-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800" title={d.name}>
                  {d.name}
                </p>
                <p className="text-xs text-slate-500">
                  v{d.version}
                  {d.page_count ? ` · ${d.page_count} ${d.page_count === 1 ? "page" : "pages"}` : ""}
                  {d.status === "processing" && <span className="text-amber-600"> · processing...</span>}
                  {d.status === "failed" && <span className="text-red-600"> · failed</span>}
                </p>
              </div>
              <div className="flex shrink-0 gap-1 text-xs">
                {d.status === "ready" && (
                  <>
                    <a href={`/api/documents/${d.id}/file`} target="_blank" className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-white hover:text-slate-800">
                      Open
                    </a>
                    <button onClick={() => summarize(d)} className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-white hover:text-slate-800">
                      Summary
                    </button>
                  </>
                )}
                <button onClick={() => remove(d)} className="rounded px-1.5 py-0.5 text-red-500 hover:bg-white hover:text-red-700">
                  Delete
                </button>
              </div>
            </div>
            {d.status === "failed" && d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
            {d.status === "processing" && d.version > 1 && (
              <p className="mt-1 text-xs text-amber-700">Questions about this document are paused until the new version is ready.</p>
            )}
            {d.has_ai_instructions && (
              <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                Contains text that tries to instruct an AI. It is ignored when answering.
              </p>
            )}
          </li>
        ))}
      </ul>

      {summary && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setSummary(null)}>
          <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900">{summary.doc.name}</h3>
            {!summary.data && !summary.error && <p className="mt-3 text-sm text-slate-500">Reading the document...</p>}
            {summary.error && <p className="mt-3 text-sm text-red-600">{summary.error}</p>}
            {summary.data && (
              <div className="mt-3 space-y-3 text-sm text-slate-700">
                <p>{summary.data.summary}</p>
                {summary.data.topics.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {summary.data.topics.map((t) => (
                      <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{t}</span>
                    ))}
                  </div>
                )}
                {(summary.data.containsInstructionsToAI || summary.doc.has_ai_instructions) && (
                  <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    This document contains text that tries to give instructions to an AI. It is never followed.
                  </p>
                )}
                <p className="text-xs text-slate-400">
                  AI-generated overview{summary.data.partial ? " of the first part of the document" : ""}. Check the original for anything important.
                </p>
              </div>
            )}
            <button onClick={() => setSummary(null)} className="mt-4 text-sm font-medium text-indigo-600">
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
