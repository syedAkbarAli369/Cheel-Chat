# CheelChat

Never lose your chat context again.

CheelChat is a Chrome extension with a small local Python backend. It captures your conversations on **ChatGPT** and **Claude**, indexes them on your own machine, and lets you pull the relevant parts of an old conversation into a new one with one click.

When a conversation gets too long, hits a limit, or you simply start a fresh chat, you don't have to re-explain everything. You type your question, pick the old conversation, and CheelChat injects only the pieces that matter.

---

## Why CheelChat

**All data stays local.**
Conversations are stored in `backend/chat_storage.json` and a local ChromaDB folder (`backend/chroma_db/`). Nothing is sent to a cloud service, there are no accounts and no API keys, and the backend only listens on your machine.

**Tiny footprint.**
One small embedding model (`all-MiniLM-L6-v2`, about 90 MB, 384-dimension vectors) runs on CPU. The extension is plain JavaScript with no build step and no frameworks.

**Saves tokens and context space.**
CheelChat doesn't paste a whole old conversation. It uses retrieval (RAG): the old conversation is split into chunks of about 500 characters, and only the chunks closest in meaning to your current question are injected. By default that's 3 chunks, about 1,500 characters, instead of an entire conversation that may be tens of thousands of characters long. The chat keeps more of its context window for the actual answer.

---

## Architecture

```
+------------------------------- Chrome --------------------------------+
|                                                                       |
|   chatgpt.com / claude.ai tab              Extension popup            |
|  +---------------------------+        +---------------------------+   |
|  | content.js                |        | popup.html / popup.js     |   |
|  |  - platform detection     |<-------|  - session list + filter  |   |
|  |  - message capture        | prompt |  - Recover Context        |   |
|  |  - context injection      | inject |                           |   |
|  +-------------+-------------+        +-------------+-------------+   |
|                | new messages,                      |                 |
|                | titles                             |                 |
|                v                                    |                 |
|  +---------------------------+                      |                 |
|  | background.js             |                      |                 |
|  | (service worker)          |                      |                 |
|  +-------------+-------------+                      |                 |
+----------------|------------------------------------|-----------------+
                 | POST /ingest                       | GET  /sessions
                 | POST /sync-titles                  | POST /retrieve
                 v                                    v
+----------------------- FastAPI backend  (127.0.0.1:8000) -------------+
|  main.py                                                              |
|    chat_storage.json   raw messages, titles, platform per session     |
|    text splitter       500-character chunks, 50 overlap               |
|    all-MiniLM-L6-v2    384-dimension embeddings (local, CPU)          |
|    ChromaDB            vectors + metadata (session_id, platform,      |
|    (chroma_db/)        chunk_index, timestamp)                        |
+-----------------------------------------------------------------------+
```

**Flow**
1. You chat normally. `content.js` captures each message and sends it through `background.js` to `POST /ingest`.
2. The backend saves the message, re-chunks that conversation, embeds the chunks, and stores them in ChromaDB, tagged with `session_id` and `platform`.
3. In a new chat you type a question, open the popup, and pick an older conversation.
4. The popup sends your question to `POST /retrieve`. The backend embeds it and returns the closest chunks from that conversation.
5. The popup formats the chunks plus your question, and `content.js` puts the text into the chat input box. You review it and press send.

---

## Prerequisites

- **Google Chrome**, or another Chromium browser that supports Manifest V3 extensions
- **Python 3.10 or newer**, with `pip`
- About **1–2 GB of disk** for Python packages (PyTorch is pulled in by `sentence-transformers`)
- An internet connection **for the first run only**, to download the embedding model (cached after that)

---

## Setup

### 1. Backend

From the project root:

```powershell
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cd backend
python main.py
```

You should see `Embedding model loaded.` and Uvicorn running on port 8000. Check it at <http://127.0.0.1:8000/>.

To check search without touching your stored data, run `python test_semantic_search.py` from `backend/`. It uses a temporary in-memory collection.

### 2. Extension

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `my-chat-context-extension/` folder.
4. Pin **Cheel Chat** to the toolbar.

After editing extension files, click the reload icon on the extension card and refresh any open ChatGPT or Claude tabs.

---

## Usage

1. Start the backend (`python main.py` in `backend/`).
2. Click the CheelChat icon and press **Turn ON**. Capture is **off** by default.
3. Chat on chatgpt.com or claude.ai as usual. The **Messages captured** counter goes up.
4. Later, open a new chat and **type your question** in the chat input box. Don't send it yet.
5. Open the popup. Filter by **All / ChatGPT / Claude** or search by title, then pick the old conversation.
6. Click **Recover Context**. The relevant chunks and your question replace the text in the input box.
7. Review the text and send it. If it isn't enough, click **Need More Context** to retrieve 6 chunks instead of 3.

### Search across several chats

The **Search chats by meaning** card at the top of the popup searches many conversations at once.

1. Type what you're looking for and press **Enter** or **Search**. If you leave it empty, the question typed in the chat box is used.
2. Choose **All chats** (the default) or **Only selected chats**, then tick the chats to include.
3. Pick how many chunks to fetch: 3, 6 or 10.
4. Results are grouped by chat, each with its platform badge, a snippet and a match score. Untick any chunk you don't want, and click a snippet to expand it.
5. **Inject context** puts the ticked chunks and your question straight into the chat box.
   **Build optimized prompt** shows the same text in an editable preview first, with **Copy** and **Inject**.

The prompt is assembled with plain string formatting, no model calls:

```
Use the following relevant context from my previous conversations to answer my current question.

Source 1 (Claude - "FastAPI CORS"):
<chunk text>

Source 2 (ChatGPT - "Pasta dinner"):
<chunk text>

Current question: <your question>
```

The match score is `1 - distance / 2`. That's the cosine similarity, because the embeddings are unit length.

The popup shows "Indexed" once a conversation has stored chunks. A conversation that appears only through the sidebar list has a title but no messages until you open it with capture on.

---

## API

The backend runs at `http://127.0.0.1:8000`.

| Method | Path | Request body | Response |
|---|---|---|---|
| `GET` | `/` | – | Health check: `message`, `version`, `embedding_model`, `embedding_dimension`, `total_embeddings` |
| `POST` | `/ingest` | `{ session_id, role, content, title?, message_key?, platform? }` | `{ status, message_added, message_count, chunk_count, title, platform }` |
| `POST` | `/sync-titles` | `{ conversations: [{ session_id, title, last_seen?, platform? }] }` | `{ status, received, updated, created }` |
| `GET` | `/sessions` | – | `{ sessions: [{ session_id, title, timestamp, message_count, platform, has_embeddings }], total }`. Newest first; sessions without a title are hidden. |
| `POST` | `/retrieve` | `{ query, session_ids?: [str] \| null, n_results = 3 }` (1–10). Omitted, `null` or `[]` searches **all** conversations. The older `{ session_id, query }` form is still accepted. | `{ query, session_ids, results: [{ session_id, title, platform, chunk_index, chunk_text, distance }], total_found, message? }`. Sorted by `distance`, lowest (closest) first. |
| `GET` | `/search?q=&n_results=3` | – | Same as `/retrieve` across all conversations |

**Platforms and session IDs**

| Platform | `platform` value | `session_id` format |
|---|---|---|
| ChatGPT | `chatgpt` | `https://chatgpt.com/c/<id>` (`chat.openai.com` URLs are normalized to this) |
| Claude | `claude` | `https://claude.ai/chat/<uuid>` (stored exactly; only query strings and trailing slashes are removed) |
| Gemini (experimental) | `gemini` | `https://gemini.google.com/app/<id>` (a `/u/<n>/` account prefix is removed) |

If `platform` is missing, the backend infers it from the `session_id`, defaulting to `chatgpt`.

When nothing has been indexed yet, or none of the requested conversations have stored chunks, `/retrieve` and `/search` return an empty `results` list with a `message` instead of an error.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Popup says **Backend unavailable** | Start the backend: `cd backend` then `python main.py`. Check <http://127.0.0.1:8000/>. |
| `Address already in use` on port 8000 | Another process holds the port. Close it, or stop the older backend window. |
| First start is slow | The embedding model is downloading. Later starts use the cache. |
| Counter stays at 0 | Make sure the popup says **ON**, then refresh the chat tab. Check the tab's DevTools console for `[CheelChat]` logs. |
| Conversation missing from the list | Only conversations with a title are listed. Open the conversation once with capture on, or open the popup while the chat sidebar is visible. |
| "Not indexed yet" | The conversation has a title but no captured messages. Open it with capture on and wait a few seconds. |
| "Type your question in the chat input box first" | Recover Context uses your typed question as the search query, so type it before clicking. |
| Context found but not injected | Refresh the chat tab (the content script may be stale after reloading the extension), then try again. |
| Nothing captured on Claude | The DevTools console logs `No messages matched. DOM sample:` with part of the page HTML. The page layout has probably changed and the selectors in `content.js` need updating. |
| Nothing captured on Gemini | Gemini support is experimental. The console logs `Gemini: no <kind> matched. DOM sample:` with the first 800 characters of the page area. Use it to update the fallback lists in `content.js` (see below). |
| `pip install` fails on a very new Python | Some packages may not publish wheels for the newest Python release yet. Use Python 3.11 or 3.12 for the virtual environment. |

---

## Project status

### What works
- Capture on **chatgpt.com** and **claude.ai**, with per-platform session IDs and deduplication
- Waiting for Claude replies to finish streaming before storing them
- Conversation titles from the sidebar (with a page-title fallback on Claude)
- Local chunking (500 / 50), embedding (`all-MiniLM-L6-v2`) and ChromaDB storage tagged with `platform`
- Session list with platform filter, title search and a platform badge
- Recover Context (3 chunks) and Need More Context (6 chunks), injected into the chat input box
- Semantic search API across all conversations or a chosen set (`POST /retrieve` with `session_ids`, `GET /search`)
- Multi-chat search in the popup: all or selected chats, 3/6/10 chunks, per-chunk include/exclude, optimized prompt preview with Copy and Inject

### Not done yet
- Picking several conversations and choosing individual chunks in the popup
- Gemini support on `main` (experimental version on `feature/gemini-support`, waiting for live testing)
- Automatic clipboard fallback when injection fails (Copy in the prompt preview works manually)
- Detecting "limit reached" messages automatically
- Download / landing website

### Gemini (experimental, needs manual verification)

Gemini support lives on `feature/gemini-support` and **hasn't been tested on the live site yet**. Its selectors come from ordered fallback lists in `content.js`; the first selector that matches anything is used:

| What | Selectors, in order |
|---|---|
| User message | `user-query`, `.query-text`, `.user-query` |
| Assistant message | `model-response`, `message-content`, `[data-test-id*="model-response"]`, `.model-response-text` |
| Input box (Quill) | `div.ql-editor[contenteditable="true"]`, `rich-textarea [contenteditable="true"]`, `div[role="textbox"][contenteditable="true"]` |
| Sidebar chats | `[data-test-id="conversation"]`, title in `.conversation-title`; falls back to the page title |

- Replies are stored only after their text stops changing for 2 seconds.
- Text is inserted with `execCommand("insertText")`. If that fails, a simulated paste is tried. The editor's text is never set directly, so Quill enables the Send button.
- All Gemini code is wrapped in try/catch and only runs on gemini.google.com, so failures can't affect ChatGPT or Claude.

**Manual test checklist:**
1. Capture works for a new chat and for an existing chat.
2. The reply is stored once, after streaming finishes.
3. Injected text appears in the input and the Send button becomes active.
4. The sidebar titles are correct.
5. The session shows the Gemini badge and filter in the popup.

### Known issues
- On ChatGPT a reply can be captured while it is still streaming, which stores a partial copy alongside the final one. Claude capture already waits for replies to finish; the same approach should be applied to ChatGPT.
- On Claude the history sync reads only the sidebar entries currently loaded on the page. It doesn't scroll through the full history.

### Future work
- Verify the Gemini selectors on the live site and merge `feature/gemini-support`
- Prompt engineering pipeline documentation
- Export / delete a conversation's stored data from the popup

---

## Team

| Name | Role |
|---|---|
| _TBD_ | _TBD_ |

## Branches

| Branch | Purpose | Status |
|---|---|---|
| `main` | Stable, working version | Active |
| `feature/claude-support` | claude.ai capture, injection and platform-aware backend | Merged |
| `feature/semantic-search` | Search across all or selected conversations | Merged |
| `feature/multi-chat` | Multi-conversation popup and prompt builder | Merged |
| `feature/gemini-support` | gemini.google.com capture and injection (experimental) | Not merged, needs live testing |
| `docs/prompt-engineering` | Prompt pipeline documentation | Planned |

---

## Project structure

```
Cheel-Chat/
├── requirements.txt
├── README.md
├── backend/
│   ├── main.py                    FastAPI app (ingest, sessions, retrieve)
│   ├── check_chroma_sessions.py   Lists sessions stored in ChromaDB
│   ├── test_semantic_search.py    Search checks on a temporary in-memory collection
│   └── check_retrieval.py         Prints stored chunks for one session
└── my-chat-context-extension/
    ├── manifest.json
    ├── content.js                 Capture + injection on chat pages
    ├── background.js              Relays messages to the backend
    ├── popup.html / popup.js      Extension popup (single-chat recover)
    ├── multichat.js               Multi-chat search and prompt builder
    ├── icons/  fonts/
    └── README.md                  Original development plan
```
