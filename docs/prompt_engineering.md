# Automated Prompt Engineering Pipeline

This document explains how CheelChat turns a question into a structured prompt built from your earlier conversations. Every step runs on your own machine. No external language-model service is called, and the prompt is assembled with plain, deterministic string formatting.

```
  Current question
        │
        ▼
 ┌──────────────────────┐
 │ 1. Query             │  all-MiniLM-L6-v2 → 384-dim unit vector
 │    vectorization     │
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 2. Semantic          │  ChromaDB nearest neighbours, top-K (3 / 6 / 10)
 │    retrieval         │  scope: all chats  or  only selected chats
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 3. Prompt            │  instruction + labelled sources + chunks
 │    structuring       │  + current question
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 4. Preview           │  editable text box, Copy button
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 5. Injection         │  text placed in the chat input box
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 6. User review       │  the user reads, edits and sends it themselves
 └──────────────────────┘
```

---

## 0. Background: how conversations are indexed

Retrieval only works on what was indexed first, so here is the indexing side in brief:

1. `content.js` captures each user and assistant message on the chat page. Replies are stored only once their text has stopped changing for 2 seconds (they stream in). If a stored reply changes later, it is re-sent with the same message key and the backend replaces the old text instead of adding a copy.
2. `POST /ingest` saves the message and rebuilds that conversation's text as `User: …` / `Assistant: …` turns.
3. The text is split with `RecursiveCharacterTextSplitter` into chunks of **500 characters** with **50 characters of overlap**. The overlap keeps a sentence that falls on a boundary readable in at least one chunk.
4. Each chunk is embedded with **all-MiniLM-L6-v2** and stored in ChromaDB with metadata: `session_id`, `platform`, `chunk_index`, `timestamp`.

---

## 1. Query vectorization

The question is embedded with the **same model** as the stored chunks (`all-MiniLM-L6-v2`), giving one 384-dimension vector. Using the same model matters: a question and a chunk about the same topic end up close together in the same vector space, even if they share few exact words.

The model normalizes its output to unit length. That lets the retrieval distance be read directly as a similarity score (see step 2).

**Where the query comes from**
- **Multi-chat search:** the text in the "Search chats by meaning" box. If that box is empty, the question typed in the chat input box is used.
- **Single-chat Recover Context:** always the question typed in the chat input box.

---

## 2. Semantic retrieval (top-K, all or selected chats)

`POST /retrieve` asks ChromaDB for the K stored chunks whose vectors are closest to the query vector.

| Setting | Values | Effect |
|---|---|---|
| `n_results` (K) | 3 (default), 6, 10. The API accepts 1–10. | How many chunks are returned in total |
| `session_ids` | omitted, `null` or `[]` | Search **all** indexed chats |
| | `["<id>"]` | Search one chat (`where = {"session_id": id}`) |
| | `["<id1>", "<id2>", …]` | Search a chosen set (`where = {"session_id": {"$in": [...]}}`) |

**Ranking and score**
- ChromaDB returns the squared Euclidean (L2) distance. Lower means closer.
- Results are sorted by distance, ascending.
- Because the vectors are unit length, `1 - distance / 2` equals the cosine similarity. The popup shows this as the "% match".

**Guard rails**
- Chats with no stored chunks are skipped.
- An empty index, an empty query, or a selection with nothing searchable returns an empty result with a `message` instead of an error.
- K is capped at 10, so a prompt can never grow without limit.

---

## 3. Prompt structuring

The prompt is built by `buildOptimizedPrompt()` in `multichat.js`, using fixed rules:

```
Use the following relevant context from my previous conversations to answer my current question.

Source 1 (<Platform> - "<Title>"):
<chunk text>

Source 2 (<Platform> - "<Title>"):
<chunk text>

Current question: <question>
```

| Part | Why it is there |
|---|---|
| **Instruction line** | Tells the chat model what the following text is and how to use it, so it doesn't treat the old excerpts as new questions. |
| **Source labels** | Each excerpt is numbered and tagged with its platform and conversation title. The model can tell separate conversations apart, and you can see where each excerpt came from. |
| **Chunks** | Only the excerpts the user left ticked, in screen order: grouped by chat, the chat with the best match first, and the closest chunks first within each chat. |
| **Current question last** | The question comes after the context, so it is the last thing the model reads before answering. |

**Fallbacks**
- A conversation with no title is labelled `"Untitled conversation"`.
- If the chat input box is empty, the search text becomes the current question.

**Single-chat format.** Recover Context uses a shorter form: `Previous context 1: …`, `Previous context 2: …`, then `Current question: …`. It doesn't need source labels because everything comes from one conversation.

Both formats are **deterministic**: the same chunks and question always produce exactly the same text.

---

## 4. Preview

**Build optimized prompt** shows the finished text in an editable box before anything touches the chat page. In the preview the user can:
- check that the right excerpts were picked,
- delete or reword anything sensitive or irrelevant,
- **Copy** the text and paste it anywhere, including chats CheelChat doesn't support,
- **Inject** the edited version.

**Inject context** skips the preview and inserts the same text directly.

---

## 5. Injection

The text is sent to `content.js` on the active tab, which writes it into that platform's input box.

| Platform | Input box |
|---|---|
| ChatGPT | `#prompt-textarea`, or the visible editable box |
| Claude | `div.ProseMirror` |
| Gemini (experimental) | Quill editor, via a list of fallback selectors |

The text is inserted with `execCommand("insertText")`, followed by an `input` event. The page treats this like real typing, so its own editor state updates and the Send button turns on. If injection fails, the popup says so, and the preview's Copy button is the manual fallback.

---

## 6. User review

CheelChat **never sends a message by itself**. Injection only fills the input box. The user reads the prompt, edits it if needed, and presses Send. The person stays in control of what is shared with the chat service.

---

## Token savings

Retrieval keeps the prompt small. The estimates below use the common rule of thumb of about **4 characters per token** for English text, so real counts vary by model and language.

| What gets sent | Characters | Approx. tokens |
|---|---|---|
| Whole earlier conversation (example: a long 40,000-character chat) | ~40,000 | ~10,000 |
| CheelChat, K = 3 (3 × 500-character chunks + about 150 characters of labels) | ~1,650 | ~410 |
| CheelChat, K = 6 | ~3,150 | ~790 |
| CheelChat, K = 10 (maximum) | ~5,150 | ~1,290 |

In this example, K = 3 sends about **4%** of the text the full conversation would, roughly a **96% reduction**. Even the maximum K = 10 stays near **13%**.

The prompt size depends on **K**, not on how long the old conversations are. Searching ten long chats costs the same as searching one short chat.

This helps in three ways:
- **Context limits.** A smaller prompt leaves more of the model's context window for its answer and the rest of the new conversation.
- **Usage limits and cost.** Plans that meter messages or tokens spend less per question.
- **Answer quality.** The model sees only the relevant excerpts, with nothing unrelated from the old conversation to distract it.

---

## Limitations

- **Chunks are fixed 500-character windows.** An idea that spans several chunks may come back only partly; raising K to 6 or 10 helps.
- **The query must be about the same topic.** Similarity search finds related meaning, not exact facts. A very short or vague query may match loosely related text.
- **Only captured text exists.** Conversations, or parts of them, that weren't captured while CheelChat was on can't be retrieved.
- **The token figures are estimates.** They depend on each model's tokenizer.
