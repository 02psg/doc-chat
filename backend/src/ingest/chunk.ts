import type { Page } from "./pdf.js";

export type Chunk = { page: number; index: number; content: string };

const TARGET = 1200;
const OVERLAP = 200;

// Chunks never cross a page (so every citation has one page number) and never split a table
// unless the table alone is bigger than a chunk, in which case it is split by rows with the header repeated.
export function chunkPages(pages: Page[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { page, text } of pages) {
    let current = "";
    const push = () => {
      if (current.trim()) chunks.push({ page, index: chunks.length, content: current.trim() });
    };

    for (const block of blocks(text)) {
      if (block.isTable) {
        if (current.length + block.text.length > TARGET) {
          push();
          current = "";
        }
        for (const part of splitTable(block.text)) {
          if (current && current.length + part.length > TARGET) {
            push();
            current = "";
          }
          current += (current ? "\n\n" : "") + part;
        }
        continue;
      }
      for (const para of block.text.split(/\n(?=\S)/)) {
        if (current.length + para.length > TARGET && current) {
          push();
          current = current.slice(-OVERLAP).replace(/^\S*\s/, "");
        }
        current += (current ? "\n" : "") + para;
      }
    }
    push();
  }
  return chunks;
}

function blocks(text: string): { text: string; isTable: boolean }[] {
  const out: { text: string; isTable: boolean }[] = [];
  for (const line of text.split("\n")) {
    const isTable = line.startsWith("|");
    const last = out[out.length - 1];
    if (last && last.isTable === isTable) last.text += "\n" + line;
    else out.push({ text: line, isTable });
  }
  return out.filter((b) => b.text.trim());
}

function splitTable(table: string): string[] {
  if (table.length <= TARGET) return [table];
  const [header, sep, ...rows] = table.split("\n");
  const parts: string[] = [];
  let part = "";
  for (const row of rows) {
    if (part && part.length + row.length > TARGET) {
      parts.push(`${header}\n${sep}\n${part}`);
      part = "";
    }
    part += (part ? "\n" : "") + row;
  }
  if (part) parts.push(`${header}\n${sep}\n${part}`);
  return parts;
}
