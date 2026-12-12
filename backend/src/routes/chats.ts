import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth.js";
import * as chats from "../repo/chats.js";
import { answerQuestion } from "../rag/answer.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ask = z.object({ question: z.string().trim().min(2).max(2000) });

export const chatsRouter = Router();
chatsRouter.use(requireAuth);
chatsRouter.param("id", (_req, res, next, id) => {
  if (!UUID.test(id)) return res.status(404).json({ error: "Chat not found" });
  next();
});

chatsRouter.get("/", async (req, res) => {
  res.json({ chats: await chats.listChats(req.userId!) });
});

chatsRouter.post("/", async (req, res) => {
  res.status(201).json({ chat: await chats.createChat(req.userId!, null) });
});

chatsRouter.get("/:id/messages", async (req, res) => {
  if (!(await chats.chatExists(req.userId!, req.params.id))) return res.status(404).json({ error: "Chat not found" });
  res.json({ messages: await chats.getMessages(req.userId!, req.params.id) });
});

chatsRouter.post("/:id/messages", async (req, res) => {
  const parsed = ask.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please type a question" });
  const chatId = req.params.id;
  if (!(await chats.chatExists(req.userId!, chatId))) return res.status(404).json({ error: "Chat not found" });

  const { question } = parsed.data;
  const previous = await chats.lastUserQuestion(req.userId!, chatId);
  const userMessage = await chats.addMessage(req.userId!, chatId, "user", question);
  await chats.setTitleIfEmpty(req.userId!, chatId, question.slice(0, 80));

  const result = await answerQuestion(req.userId!, question, previous);
  const assistantMessage = await chats.addMessage(req.userId!, chatId, "assistant", result.answer, result.citations);
  res.json({ userMessage, assistantMessage: { ...assistantMessage, status: result.status } });
});

chatsRouter.delete("/:id", async (req, res) => {
  if (!(await chats.deleteChat(req.userId!, req.params.id))) return res.status(404).json({ error: "Chat not found" });
  res.json({ ok: true });
});
