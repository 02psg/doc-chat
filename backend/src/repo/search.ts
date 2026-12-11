import { pool } from "../db.js";

export type Hit = {
  chunkId: string;
  documentId: string;
  name: string;
  version: number;
  page: number;
  content: string;
  score: number;
};

export async function searchChunks(userId: string, embedding: number[], limit = 8): Promise<Hit[]> {
  const { rows } = await pool.query(
    `select c.id as "chunkId", d.id as "documentId", d.name, d.version, c.page, c.content,
            1 - (c.embedding <=> $2::vector) as score
       from chunks c
       join documents d on d.id = c.document_id
      where c.user_id = $1 and d.user_id = $1
        and d.is_active and d.status = 'ready'
        -- while a newer version is still processing, the old one must not answer either
        and not exists (
          select 1 from documents n
           where n.user_id = $1 and n.name = d.name and n.version > d.version
        )
      order by c.embedding <=> $2::vector
      limit $3`,
    [userId, `[${embedding.join(",")}]`, limit],
  );
  return rows.map((r) => ({ ...r, score: Number(r.score) }));
}

export async function documentsBeingUpdated(userId: string): Promise<string[]> {
  const { rows } = await pool.query(
    `select distinct name from documents where user_id = $1 and status = 'processing' and version > 1`,
    [userId],
  );
  return rows.map((r) => r.name);
}

export async function firstChunks(userId: string, documentId: string, maxChars = 9000) {
  const { rows } = await pool.query(
    `select c.page, c.content from chunks c
      where c.document_id = $2 and c.user_id = $1
      order by c.chunk_index`,
    [userId, documentId],
  );
  const picked: { page: number; content: string }[] = [];
  let total = 0;
  for (const r of rows) {
    if (total + r.content.length > maxChars) break;
    picked.push(r);
    total += r.content.length;
  }
  return { chunks: picked, truncated: picked.length < rows.length };
}
