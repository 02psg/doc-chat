import { pool } from "../db.js";

// Every function takes userId and filters by it. Route handlers never query these tables directly.

export type DocumentRow = {
  id: string;
  name: string;
  version: number;
  is_active: boolean;
  status: "processing" | "ready" | "failed";
  error: string | null;
  page_count: number | null;
  file_path: string | null;
  created_at: string;
};

export async function listDocuments(userId: string) {
  const { rows } = await pool.query(
    `select d.id, d.name, d.version, d.is_active, d.status, d.error, d.page_count, d.created_at, d.has_ai_instructions,
            (select count(*)::int from chunks c where c.document_id = d.id) as chunk_count
       from documents d
      where d.user_id = $1
      order by d.name, d.version desc`,
    [userId],
  );
  return rows;
}

export async function getDocument(userId: string, id: string): Promise<DocumentRow | null> {
  const { rows } = await pool.query("select * from documents where id = $1 and user_id = $2", [id, userId]);
  return rows[0] ?? null;
}

export async function createVersion(userId: string, name: string): Promise<DocumentRow> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    // serialize concurrent uploads of the same name for this user
    await client.query("select pg_advisory_xact_lock(hashtext($1 || $2))", [userId, name]);
    const { rows } = await client.query(
      `insert into documents (user_id, name, version, is_active, status)
       values ($1, $2, coalesce((select max(version) from documents where user_id = $1 and name = $2), 0) + 1, false, 'processing')
       returning *`,
      [userId, name],
    );
    await client.query("commit");
    return rows[0];
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export async function setFilePath(userId: string, id: string, filePath: string) {
  await pool.query("update documents set file_path = $3 where id = $1 and user_id = $2", [id, userId, filePath]);
}

export async function saveChunksAndActivate(
  userId: string,
  doc: DocumentRow,
  pageCount: number,
  hasAiInstructions: boolean,
  chunks: { page: number; index: number; content: string; embedding: number[] }[],
): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const c of chunks) {
      await client.query(
        `insert into chunks (document_id, user_id, page, chunk_index, content, embedding)
         values ($1, $2, $3, $4, $5, $6)`,
        [doc.id, userId, c.page, c.index, c.content, `[${c.embedding.join(",")}]`],
      );
    }
    // Older versions are removed outright, not just hidden, so their text can never be retrieved again.
    const { rows: old } = await client.query(
      `delete from documents where user_id = $1 and name = $2 and version < $3 returning id, file_path`,
      [userId, doc.name, doc.version],
    );
    await scrubCitations(client, userId, old.map((o) => o.id));
    await client.query(
      `update documents set status = 'ready', is_active = true, page_count = $3, has_ai_instructions = $4
        where id = $1 and user_id = $2`,
      [doc.id, userId, pageCount, hasAiInstructions],
    );
    await client.query("commit");
    return old.map((o) => o.file_path).filter(Boolean);
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export async function markFailed(userId: string, id: string, error: string) {
  await pool.query("update documents set status = 'failed', error = $3 where id = $1 and user_id = $2", [
    id,
    userId,
    error.slice(0, 500),
  ]);
}

// Deletes every version of the document. Returns file paths so the caller can remove them from disk.
export async function deleteDocument(userId: string, id: string): Promise<string[] | null> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query(
      `delete from documents
        where user_id = $1 and name = (select name from documents where id = $2 and user_id = $1)
        returning id, file_path`,
      [userId, id],
    );
    if (!rows.length) {
      await client.query("rollback");
      return null;
    }
    await scrubCitations(client, userId, rows.map((r) => r.id));
    await client.query("commit");
    return rows.map((r) => r.file_path).filter(Boolean);
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

// Answers built from a deleted document still contain its content, so they go too.
async function scrubCitations(client: { query: typeof pool.query }, userId: string, documentIds: string[]) {
  if (!documentIds.length) return;
  await client.query(
    `update messages m
        set content = 'This answer was removed because a document it was based on has been deleted or replaced.',
            citations = '[]'
       from chats c
      where m.chat_id = c.id and c.user_id = $1 and m.role = 'assistant'
        and exists (select 1 from jsonb_array_elements(m.citations) e where e->>'documentId' = any($2::text[]))`,
    [userId, documentIds],
  );
}

export async function failInterruptedJobs() {
  await pool.query(
    "update documents set status = 'failed', error = 'Processing was interrupted. Please upload the file again.' where status = 'processing'",
  );
}
