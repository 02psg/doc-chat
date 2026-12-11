import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type Page = { page: number; text: string };

type Item = { str: string; x: number; y: number; width: number; height: number };

// A horizontal gap wider than ~0.8em between two text runs on one line usually means a new table column.
// Normal word spacing is around 0.25-0.35em, so this leaves a safe margin.
const columnGap = (fontSize: number) => Math.max(6, fontSize * 0.8);

export async function parsePdf(data: Uint8Array): Promise<Page[]> {
  const task = getDocument({ data, useSystemFonts: false });
  const pdf = await task.promise;
  const pages: Page[] = [];

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items as any[]) {
      if (!it.str || !it.str.trim()) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height || 10 });
    }
    pages.push({ page: n, text: toText(items) });
    page.cleanup();
  }
  await task.destroy();
  return pages;
}

function toText(items: Item[]): string {
  const lines: Item[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find((l) => Math.abs(l[0]!.y - it.y) <= Math.max(2, it.height * 0.3));
    if (line) line.push(it);
    else lines.push([it]);
  }

  const rendered = lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    const cells: string[] = [line[0]!.str];
    for (let i = 1; i < line.length; i++) {
      const prev = line[i - 1]!;
      const gap = line[i]!.x - (prev.x + prev.width);
      if (gap > columnGap(line[i]!.height)) cells.push(line[i]!.str);
      else cells[cells.length - 1] += (gap > 1 ? " " : "") + line[i]!.str;
    }
    return cells.map((c) => c.trim());
  });

  // Runs of 2+ consecutive multi-cell lines become markdown tables so rows stay intact for the model.
  const out: string[] = [];
  let table: string[][] = [];
  const flush = () => {
    if (table.length >= 2) {
      const width = Math.max(...table.map((r) => r.length));
      const row = (r: string[]) => "| " + [...r, ...Array(width - r.length).fill("")].join(" | ") + " |";
      out.push("", row(table[0]!), "|" + " --- |".repeat(width), ...table.slice(1).map(row), "");
    } else {
      out.push(...table.map((r) => r.join(" ")));
    }
    table = [];
  };
  for (const cells of rendered) {
    if (cells.length >= 2) table.push(cells);
    else {
      flush();
      out.push(cells[0] ?? "");
    }
  }
  flush();
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
