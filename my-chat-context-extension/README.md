# CheelChat

PHASE 1: Extension Skeleton (Week 1)
- manifest.json with permissions: activeTab, storage, scripting, host_permissions for *://chat.openai.com/* only (ChatGPT-only MVP)
- popup.html + popup.js: simple ON/OFF toggle
- background.js: service worker to relay messages
- content.js: runs on ChatGPT page
- Test: Load unpacked in Chrome, verify popup opens

PHASE 2: DOM Capture Logic (Week 1-2)
- In content.js, write getChatMessages() for ChatGPT only
- Selectors: div[data-message-author-role="user"] and div[data-message-author-role="assistant"], get innerText
- MutationObserver watches chat container for new messages
- Extract each new message, pair as { role, content }
- Capture current URL as session_id (each ChatGPT conversation has its own URL)
- Send { session_id, role, content } to background.js via chrome.runtime.sendMessage

PHASE 3: Local Storage, Message Counter & Backend Sync (Week 3)
- background.js receives messages, saves temporarily in chrome.storage.local, keyed by session_id
- Track message count per session in storage, send count to popup.js to display "X messages used" in the popup UI
- Build FastAPI server, endpoint POST /ingest, accepts { session_id, role, content }
- background.js syncToBackend() sends stored chats to http://localhost:8000/ingest
- Test: run uvicorn, send a ChatGPT message, confirm JSON hits Python terminal with correct session_id

PHASE 4: Chunking, Embedding & Session Tagging (Week 4-5)
- Use LangChain RecursiveCharacterTextSplitter, chunk size 500, overlap 50
- Every chunk gets metadata: session_id, platform ("chatgpt"), timestamp, chunk_id
- Load sentence-transformers all-MiniLM-L6-v2, embed each chunk (384-dim vector)
- Store vector + text + metadata in ChromaDB (chromadb.PersistentClient)
- Add a helper endpoint GET /sessions that returns distinct session_ids with a title/timestamp, so the extension can list past sessions later

PHASE 5: Reserved / Not in MVP scope
- Auto-detect "limit reached" UI text — deferred, not building this in sprint 1
- Note in doc explicitly: "Phase 5 intentionally skipped for MVP, revisit post-MVP if time allows"

PHASE 6: Retrieval Logic (Week 7)
- New endpoint POST /retrieve, input: { session_id, query }
- Embed query with same all-MiniLM-L6-v2 model
- Query ChromaDB filtered by session_id (where metadata.session_id == session_id), top 3 chunks
- Return chunks as JSON array

PHASE 7: Session Picker + Injection (Week 8) — CRITICAL PART
- In popup.js, call GET /sessions, render dropdown list of past ChatGPT sessions (title/timestamp)
- User picks a session, types their prompt in ChatGPT's input box
- User clicks "Recover Context" — sends { session_id, query: currentPromptText } to /retrieve
- content.js injectContext(chunks): target ChatGPT's textarea#prompt-textarea or div[contenteditable="true"]
- Format: "Continuing from our previous chat:\n\n---\n[Chunk 1]\n---\n[Chunk 2]"
- Set input box value/innerText to formatted text + original user query
- Add secondary hidden "Need More Context" button — reruns same /retrieve call with current prompt box text as query

PHASE 8: Website & Distribution (Week 9)
- Simple React/Vanilla site, hero: "Never lose your AI chat context again"
- Download button — zip extension folder (exclude node_modules)
- Install instructions: unzip, chrome://extensions/, enable Developer mode, Load unpacked
- Host free on Vercel or Netlify

PHASE 9: Polish & Edge Cases (Week 10+)
- Manual fallback: if injection fails (textarea not found), copy context to clipboard, alert "Paste this into chat manually"
- Toast notification in popup: "Context Injected!"
- Performance: load embedding model once globally in FastAPI, avoid reloading per request
- Note deferred items for future: multi-platform (Claude, Gemini) support, auto-detect limit reached
