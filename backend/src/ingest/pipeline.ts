import { readFile, rm } from "node:fs/promises";
import { embed } from "../ai/ollama.js";
import { markFailed, saveChunksAndActivate, type DocumentRow } from "../repo/documents.js";
import { chunkPages } from "./chunk.js";
import { parsePdf, type Page } from "./pdf.js";
import { findInstructions } from "../rag/injection.js";

// One job at a time: the GPU is shared with chat, and parallel embedding mostly just thrashes it.
let queue: Promise<void> = Promise.resolve();

export function enqueueIngest(userId: string, doc: DocumentRow) {
  queue = queue.then(() => ingest(userId, doc)).catch(() => {});
}

async function ingest(userId: string, doc: DocumentRow) {
  try {
    const data = await readFile(doc.file_path!);
    const pages = await extract(doc.name, data);
    const chunks = chunkPages(pages);
    if (!chunks.length) {
      throw new Error("No readable text found. Scanned PDFs (images of text) are not supported yet.");
    }
    const vectors = await embed(
      chunks.map((c) => `${doc.name}, page ${c.page}\n${c.content}`),
      "document",
    );
    const replacedFiles = await saveChunksAndActivate(
      userId,
      doc,
      pages.length,
      pages.some((p) => findInstructions(p.text).length > 0),
      chunks.map((c, i) => ({ ...c, embedding: vectors[i]! })),
    );
    await Promise.all(replacedFiles.map((f) => rm(f, { force: true })));
    console.log(`ingested document ${doc.id}: ${pages.length} pages, ${chunks.length} chunks`);
  } catch (err) {
    console.error(`ingest failed for ${doc.id}:`, (err as Error).message);
    await markFailed(userId, doc.id, (err as Error).message);
  }
}

async function extract(name: string, data: Buffer): Promise<Page[]> {
  if (name.toLowerCase().endsWith(".pdf")) return parsePdf(new Uint8Array(data));
  // plain text and markdown: treat the whole file as one page
  return [{ page: 1, text: data.toString("utf8") }];
}
