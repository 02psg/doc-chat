import { pool } from "../db.js";

export type Citation = {
  n: number;
  documentId: string;
  name: string;
  version: number;
  page: number;
  quote: string;
};

export async function listChats(userId: string) {
  const { rows } = await pool.query(
    "select id, title, created_at from chats where user_id = $1 order by created_at desc",
    [userId],
  );
  return rows;
}

export async function createChat(userId: string, title: string | null) {
  const { rows } = await pool.query(
    "insert into chats (user_id, title) values ($1, $2) returning id, title, created_at",
    [userId, title],
  );
  return rows[0];
}

export async function chatExists(userId: string, chatId: string) {
  const { rowCount } = await pool.query("select 1 from chats where id = $1 and user_id = $2", [chatId, userId]);
  return rowCount === 1;
}

export async function getMessages(userId: string, chatId: string) {
  const { rows } = await pool.query(
    `select m.id, m.role, m.content, m.citations, m.created_at
       from messages m join chats c on c.id = m.chat_id
      where m.chat_id = $1 and c.user_id = $2
      order by m.created_at`,
    [chatId, userId],
  );
  return rows;
}

export async function addMessage(
  userId: string,
  chatId: string,
  role: "user" | "assistant",
  content: string,
  citations: Citation[] = [],
) {
  const { rows } = await pool.query(
    `insert into messages (chat_id, role, content, citations)
     select $1, $3, $4, $5 from chats where id = $1 and user_id = $2
     returning id, role, content, citations, created_at`,
    [chatId, userId, role, content, JSON.stringify(citations)],
  );
  return rows[0];
}

export async function lastUserQuestion(userId: string, chatId: string): Promise<string | null> {
  const { rows } = await pool.query(
    `select m.content from messages m join chats c on c.id = m.chat_id
      where m.chat_id = $1 and c.user_id = $2 and m.role = 'user'
      order by m.created_at desc limit 1`,
    [chatId, userId],
  );
  return rows[0]?.content ?? null;
}

export async function setTitleIfEmpty(userId: string, chatId: string, title: string) {
  await pool.query("update chats set title = $3 where id = $1 and user_id = $2 and title is null", [
    chatId,
    userId,
    title,
  ]);
}

export async function deleteChat(userId: string, chatId: string) {
  const { rowCount } = await pool.query("delete from chats where id = $1 and user_id = $2", [chatId, userId]);
  return rowCount === 1;
}
