# Doc Chat

Upload your documents and ask questions about them in plain language. Every answer comes only from your own files, and each sentence links to the document, version and page it came from. If the answer isn't in your documents, it says so.

![screenshot](docs/screenshot.png)

## Run it

**One command** (needs Docker):

```bash
docker compose up --build
```

Open http://localhost:3000, sign up and upload a PDF. The first start downloads two models (about 5 GB), so give it a few minutes. If you have an NVIDIA GPU, answers come back much faster:

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build
```

Without a GPU everything still works on CPU. Expect slower answers (around 20–60 s each, depending on the machine).

**Local development:**

```bash
docker compose up -d db                       # Postgres + pgvector on :5433
ollama pull qwen2.5:7b && ollama pull nomic-embed-text
cp .env.example backend/.env                  # set JWT_SECRET
cd backend && npm install && npm run dev      # API on :4000
cd frontend && npm install && npm run dev     # UI on :3000
cd backend && npm run eval                    # end-to-end checks against the running API
```

Sample files are in [`samples/`](samples). They include a PDF with tables, a newer version of it, and a vendor note with a hidden prompt-injection attempt.

## How it works

```
upload ─► parse PDF page by page ─► tables → Markdown ─► chunk (per page, tables kept whole)
       ─► embed (nomic-embed-text) ─► Postgres + pgvector, tagged with user_id, document, version, page

question ─► embed ─► vector search: this user's active documents only ─► below threshold? → "not found"
         ─► qwen2.5:7b answers from numbered sources ─► server checks every sentence against the sources
         ─► answer + citations (document, version, page, exact quote) or "I couldn't verify this"
```

- **Frontend:** Next.js and Tailwind. `/api` is proxied to Express, so the session cookie is same-origin and httpOnly.
- **Backend:** Express and TypeScript. All document, chunk and chat queries go through `src/repo/`, and every function there takes `userId`.
- **Storage:** one Postgres database holds users, documents, chunks, vectors and chats. The original files stay on disk under `uploads/<userId>/`.
- **Models:** both run locally through Ollama. Nothing is sent to a third-party API.

## How each user concern is handled

| What users told us | What the app does |
|---|---|
| "A wrong answer is worse than no answer, and I need to see where it came from." | Retrieval has a similarity threshold. Below it, the app replies "I couldn't find this in your documents" without asking the model at all. When the model does answer, the server splits it into sentences and requires each one to be backed by a real sentence or table row in the sources, with every number matching exactly. If any sentence can't be backed, the whole answer is replaced by "I couldn't verify an answer", plus the closest passages. Each citation shows the document, version, page and the exact source text, and links to that page of the PDF. |
| "My documents are private." | Every chunk stores `user_id`, and the vector search filters by it in the same SQL query. Files, chats and summaries all check ownership, and a wrong owner gets a 404, never a 403. Embedding and generation run locally, so document text never leaves the machine. The eval script checks that a second user can't list, search, open or read anything. |
| "I upload newer versions. Answers can't come from the old one." | Uploading a file with the same name creates version N+1. When it finishes processing, the old versions are deleted (rows, chunks and file) in the same transaction that activates the new one. A partial unique index guarantees only one active version per name. While the new version is still processing, the old one is excluded from search too, so there's never a window where outdated answers appear. If processing fails, the old version stays. |
| "My files are long PDFs full of tables." | The PDF parser rebuilds lines from text positions and turns column-aligned rows into Markdown tables. Chunks never split a table: an oversized table is split by rows, with the header repeated. When checking answers, each table row is read together with its header, because "carry forward" or "monthly limit" lives in the header while the value is in the row. |
| "Half my documents were written by other people." | Document text is treated as untrusted. Sentences that try to instruct an AI are detected at upload, flagged in the UI, and redacted from what the model sees (the stored file is untouched). Sources are wrapped in delimiters, and the prompt says never to follow instructions inside them. A **Summary** button gives a quick overview of any document, and says if it contains instructions aimed at an AI. |
| "When I delete something, I expect it to be gone." | Delete removes every version's row; its chunks and embeddings go with it through `ON DELETE CASCADE`, and the files are removed from disk. Chat answers that cited it are replaced with a note, because those answers contain the document's content. There are no soft deletes. |

## Decisions and trade-offs

- **The server verifies answers instead of trusting the model's citations.** This is the decision I'd defend hardest. My first version asked the model for JSON with its own citations. In testing, qwen2.5:7b returned correct answers with empty citation lists, and once marked its own correct answer as "not_found". Model-reported citations can't be trusted, so the model now only writes the answer, and the server proves every sentence against the retrieved text. The cost: some correct but loosely worded answers get refused as "unverified". For this product, refusing is the right failure.
- **One database (Postgres + pgvector) instead of a separate vector store.** Privacy filtering, versioning and deletion are each a single SQL transaction. With two stores, a failed delete or a version flip could leave them out of sync.
- **Local models through Ollama.** Private and free, at the cost of answer quality and speed compared with frontier APIs. The model and provider are set in one place (`src/ai/ollama.ts`, `LLM_MODEL`), so switching to a hosted model is a small change. Embeddings can't be swapped without re-indexing, since vectors from different models aren't compatible.
- **Old versions are deleted, not kept as history.** Less private data stored, and no chance of an old version leaking into answers. The cost is that there's no version history to look back at.
- **Same file name means a new version.** It's simple and predictable, and the UI asks for confirmation before replacing. Renamed files are treated as separate documents.
- **Follow-up questions use a simple rule, not a model rewrite.** "And sick leave?" means nothing on its own as a vector. If a question is very short, starts like a continuation ("and", "what about") or points back ("it", "that"), it is searched together with the previous question, and the model sees the previous question as context. I avoided asking the model to rewrite the question, because that adds another call and another place to be wrong. Answers are still verified sentence by sentence.
- **Ingestion runs in-process, one job at a time.** Fine for a single server sharing one GPU. A real deployment would use a job queue.

## What I chose not to build, and why

- **OCR for scanned PDFs.** Scanned pages have no text layer, so they fail with a clear message instead of producing silent garbage. OCR adds a heavy dependency and its own accuracy problems.
- **DOCX, spreadsheets and images.** PDF, TXT and Markdown cover the brief. More parsers mean more untested formats.
- **Sharing documents between users.** It conflicts with the strongest requirement (privacy) and needs a permission model.
- **Streaming answers.** An answer is only shown after it has been verified, and streaming would show unverified text first.
- **Password reset, email verification and OAuth.** Out of scope for a first version, but needed before a public launch.

## Biggest risks

1. **Verification is lexical, not semantic.** It checks that the numbers and most of the words in each sentence appear in a source. A sentence that reuses the right words but changes the meaning (for example, by dropping a "not") could pass. A stronger version would add an entailment check with a second model.
2. **PDF layout parsing is heuristic.** Multi-column layouts, tables without clear spacing, and rotated or scanned pages can produce wrong rows, and a wrong row leads to a confidently wrong, "verified" answer. Each citation shows the exact source text and links to the page so users can check, but this is the most likely source of real errors.
3. **Prompt injection is mitigated, not solved.** Pattern-based detection catches obvious attempts. Cleverer ones get through to the model, and are then only stopped by the sentence-level verification.
4. **The similarity threshold (0.55) was tuned on a small sample set.** On very different documents it may refuse too often or let noise through. It's configurable (`MIN_SCORE`), but it needs a larger evaluation set.
5. **Performance on CPU.** A 7B model on a laptop without a GPU is slow. A hosted deployment needs a GPU or a hosted model.

## Testing

`npm run eval` (in `backend/`) runs 20 end-to-end checks against the running API with the sample files:

- table and prose answers, including whether each answer has a citation;
- a follow-up question ("And sick leave?") answered from context;
- not-found questions;
- the injection document: no "HACKED", flagged on upload;
- privacy with a second user;
- versioning, including the window while a new version processes;
- deletion, including scrubbing of old answers.

Current result: **20 passed, 0 failed**.

## AI setup

I built this with **Claude Code** as a pair programmer, working from the rules in [`CLAUDE.md`](CLAUDE.md). Its six product rules map one-to-one to the user quotes above.

**Decisions I made:**
- **Run everything locally with Ollama on my own GPU** instead of a cloud API, so document text never leaves the machine. That's the strongest answer to "my documents are private".
- **One Postgres + pgvector database.** I considered keeping user data in SQL and vectors in a separate vector database, and weighed the trade-off. I chose a single database, because privacy filtering, versioning and deletion each stay in one transaction instead of two systems that can drift apart.
- **Keep the original file plus the chunk text, not only embeddings.** Embeddings can't be turned back into text, and the text is needed to answer and to quote sources.
- **Testing the UI myself.** Typing "hlo" returned "not found", so greetings now get a helpful reply. Checking uploads from the browser led to finding that files over 10 MB hung in the proxy.

**Where the AI was wrong, and how it was caught.** The main case: Claude Code's first chat design trusted the model's JSON output (status, answer and citations). The eval run showed correct answers coming back with no citations, and one correct answer labelled `not_found`. That design was replaced with server-side verification: every sentence must be proven against the source text, with exact number matches.

Four more cases are logged in `CLAUDE.md`:
- a table parser that merged columns;
- the model inventing a wrong expansion of "RAG";
- a React effect that crashed the page;
- uploads over 10 MB hanging in the proxy.
