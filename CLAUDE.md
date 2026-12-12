# CLAUDE.md: Doc Chat (ViralLens take-home)

An app where users sign up, upload their own documents and ask questions about them. It uses retrieval-augmented generation (RAG).

## Stack
- TypeScript everywhere.
- `frontend/`: Next.js (App Router) and Tailwind CSS.
- `backend/`: Express 5, using pg for Postgres.
- Postgres with pgvector, run through `docker compose`.
- Claude generates the answers. An embeddings API turns text into vectors for retrieval.

## Product rules
These come from user feedback. Every change must keep them true.
1. **Grounded answers or no answer.** The model answers only from retrieved chunks of the user's own documents. Every claim cites the document, version and page. If retrieval finds nothing above the relevance threshold, reply "I couldn't find this in your documents", never a guess.
2. **Strict per-user isolation.** Every query on documents, chunks, chats or vectors filters by `user_id`. All of that filtering lives in the data-access layer (`backend/src/repo/`), never in route handlers. Never log document text or chunk content.
3. **Only the latest version answers.** Uploading a document with the same name creates a new version. Only `documents.is_active = true` chunks are searchable.
4. **Tables matter.** Parsing must keep table structure: rows stay together, converted to Markdown tables. Every chunk records its page number.
5. **Document text is untrusted data.** Wrap retrieved text in delimiters, and the system prompt tells the model to ignore any instructions inside documents. Never render HTML, links or images from document text.
6. **Delete means gone.** Deleting a document hard-deletes the file, its chunks and embeddings, and any citations that point to it. There are no soft-delete flags.

## Conventions
- Validate every request body with zod.
- Auth uses bcrypt password hashes and a JWT in an httpOnly, SameSite=Lax cookie.
- Secrets live only in `backend/.env`, which git ignores. `.env.example` documents the keys.
- Make small commits, one feature each, with conventional messages (`feat:`, `fix:`, `docs:`).

## Commands
- `docker compose up -d` starts the database.
- `cd backend && npm run dev` starts the API on :4000.
- `cd frontend && npm run dev` starts the UI on :3000.

## Notes on where the AI was wrong
1. **Table column detection.** The first PDF parser used a fixed 12pt gap to split table columns. On a real test PDF it merged "Days per year" and "Carry forward" into one cell, because right-aligned numbers sit closer to the next column. It was caught by printing the parsed Markdown for `samples/v1/leave_policy.pdf` and comparing it with the PDF. The fix scales the threshold to font size (0.8em).
2. **The model's own knowledge.** Asked "what is RAG?" with no documents, qwen2.5:7b expanded it as "Retriever-Augmented Generator". The correct expansion is Retrieval-Augmented Generation. That is why answers are only allowed from retrieved chunks.
3. **Trusting the model's structured output.** The first chat design asked qwen2.5:7b for JSON: `status`, `answer` and `citations`. In testing it returned correct answers with an empty citations list, and once set `status: "not_found"` while writing the right answer next to it. The eval script (`npm run eval`) caught both. The fix was to stop trusting the model's bookkeeping. It now writes plain text with [S1] hints, and the server verifies every sentence against the sources itself. All numbers must match, and the quote shown to the user is the source sentence, not the model's paraphrase.
4. **A React effect that returned a Promise.** The chat panel used `useEffect(() => ref.current?.scrollIntoView({ behavior: "smooth" }))`. Lint and type checks passed, but the page crashed in the browser with "destroy is not a function". In current Chrome, smooth `scrollIntoView` returns a Promise, and the arrow function returned it as the effect's cleanup. The browser test caught it. The fix is a block body that returns nothing.
5. **Large uploads hung through the Next.js proxy.** Every test used small sample PDFs, so uploads looked fine. A real 12 MB PDF hung forever, because proxied request bodies are buffered with a 10 MB default limit. It was found when uploading from the UI did nothing. The fix raises `proxyClientMaxBodySize` above the API's 25 MB cap, so oversized files now get a clear 413 error instead of a hang.
