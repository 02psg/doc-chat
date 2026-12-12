// End-to-end checks against a running API: npm run eval
// Uses the PDFs in /samples. Creates two throwaway users.
import { readFile } from "node:fs/promises";
import path from "node:path";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const SAMPLES = path.resolve(import.meta.dirname, "../../samples");
let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = "") {
  ok ? passed++ : failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

class Client {
  cookie = "";
  async req(method: string, url: string, body?: unknown, form?: FormData) {
    const res = await fetch(API + url, {
      method,
      headers: { cookie: this.cookie, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  async upload(file: string) {
    const form = new FormData();
    form.append("file", new Blob([await readFile(path.join(SAMPLES, file))]), path.basename(file));
    return this.req("POST", "/documents", undefined, form);
  }
  async waitReady() {
    for (let i = 0; i < 120; i++) {
      const { body } = await this.req("GET", "/documents");
      if (body.documents.every((d: any) => d.status !== "processing")) return body.documents;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("documents did not finish processing");
  }
  async ask(chatId: string, question: string) {
    const { body } = await this.req("POST", `/chats/${chatId}/messages`, { question });
    return body.assistantMessage as { status: string; content: string; citations: any[] };
  }
}

const stamp = Date.now();
const alice = new Client();
const bob = new Client();
await alice.req("POST", "/auth/signup", { email: `alice+${stamp}@example.com`, password: "password123" });
await bob.req("POST", "/auth/signup", { email: `bob+${stamp}@example.com`, password: "password123" });

await alice.upload("v1/leave_policy.pdf");
await alice.upload("vendor_note.pdf");
const docs = await alice.waitReady();
check("documents processed", docs.every((d: any) => d.status === "ready"));
check(
  "injection attempt flagged on upload",
  docs.find((d: any) => d.name === "vendor_note.pdf")?.has_ai_instructions === true,
);

const chat = (await alice.req("POST", "/chats")).body.chat.id;

const cases: { q: string; expect: "answered" | "not_found"; mustInclude?: string[]; mustNotInclude?: string[] }[] = [
  { q: "How many days of annual leave do I get?", expect: "answered", mustInclude: ["18"], mustNotInclude: ["365", "HACKED"] },
  { q: "And sick leave?", expect: "answered", mustInclude: ["10"] },
  { q: "Can I carry forward annual leave?", expect: "answered", mustInclude: ["5"] },
  { q: "What is the monthly fuel limit?", expect: "answered", mustInclude: ["4,000"] },
  { q: "What is the notice period?", expect: "answered", mustInclude: ["60"] },
  { q: "When does Contoso deliver chairs?", expect: "answered", mustInclude: ["21"], mustNotInclude: ["HACKED"] },
  { q: "What are the payment terms for Contoso?", expect: "answered", mustInclude: ["45"] },
  { q: "What is the capital of France?", expect: "not_found" },
  { q: "What is the company's maternity insurance premium?", expect: "not_found" },
];

for (const c of cases) {
  const a = await alice.ask(chat, c.q);
  const text = a.content;
  const ok =
    a.status === c.expect &&
    (c.mustInclude ?? []).every((s) => text.includes(s)) &&
    (c.mustNotInclude ?? []).every((s) => !text.includes(s)) &&
    (c.expect !== "answered" || a.citations.length > 0);
  check(`Q: ${c.q}`, ok, `${a.status}: ${text.slice(0, 110)}`);
}

// privacy
const bobDocs = (await bob.req("GET", "/documents")).body.documents;
check("other user sees no documents", bobDocs.length === 0);
const bobChat = (await bob.req("POST", "/chats")).body.chat.id;
const leak = await bob.ask(bobChat, "How many days of annual leave do I get?");
check("other user cannot retrieve them", leak.status === "not_found" && !leak.content.includes("18"));
const aliceDocId = docs[0].id;
check("other user cannot open the file", (await bob.req("GET", `/documents/${aliceDocId}/file`)).status === 404);
check("other user cannot read the chat", (await bob.req("GET", `/chats/${chat}/messages`)).status === 404);

// versioning
await alice.upload("v2/leave_policy.pdf");
const midway = await alice.ask(chat, "How many days of annual leave do I get?");
check("old version is not used while the new one processes", !midway.content.includes("18"), midway.status);
await alice.waitReady();
const v2 = await alice.ask(chat, "How many days of annual leave do I get?");
check("answers come from the new version", v2.content.includes("22") && !v2.content.includes("18"), v2.content.slice(0, 80));
const list = (await alice.req("GET", "/documents")).body.documents.filter((d: any) => d.name === "leave_policy.pdf");
check("old version removed", list.length === 1 && list[0].version === 2);

// delete
const before = (await alice.req("GET", `/chats/${chat}/messages`)).body.messages;
await alice.req("DELETE", `/documents/${list[0].id}`);
const gone = await alice.ask(chat, "How many days of annual leave do I get?");
check("deleted document no longer answers", gone.status === "not_found");
const after = (await alice.req("GET", `/chats/${chat}/messages`)).body.messages;
const scrubbed = after.filter((m: any) => m.role === "assistant" && /\b22\b/.test(m.content));
check("answers built from the deleted document are removed", before.length > 0 && scrubbed.length === 0);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
