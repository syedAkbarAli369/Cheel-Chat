// ============================================================
// CHEELCHAT MULTI-CHAT SEMANTIC SEARCH
//
// Searches all chats or a chosen set, lets the user pick
// individual chunks, and builds a structured prompt from them.
// Prompt building is plain string formatting (no model calls).
//
// Depends on popup.js for:
//   window.CheelChat.getCurrentPromptFromTab()
//   window.CheelChat.injectIntoChat(text)
//   the "cheelchat:sessions" event (session list)
// ============================================================

(() => {

    const FALLBACK_BACKEND_URL =
        "http://127.0.0.1:8000";

    const BACKEND_DOWN_MESSAGE =
        "Backend not running. Start python main.py in backend/";

    const PROMPT_INTRO =
        "Use the following relevant context from my previous conversations to answer my current question.";

    const PLATFORM_LABELS = {
        chatgpt: "ChatGPT",
        claude: "Claude"
    };


    // ========================================================
    // STATE
    // ========================================================

    const state = {
        sessions: [],
        sessionsError: "",
        scope: "all",
        selectedIds: new Set(),
        lastQuery: "",
        // Question taken when the search ran: the chat-box
        // text if there was any, otherwise the search text.
        question: "",
        results: [],
        // Keys of chunks the user unticked.
        excluded: new Set(),
        busy: false
    };


    let els = {};


    // ========================================================
    // HELPERS
    // ========================================================

    function backendUrl() {

        return (
            window.CheelChat?.BACKEND_URL ||
            FALLBACK_BACKEND_URL
        );
    }


    function platformOf(
        item
    ) {

        const platform =
            String(
                item?.platform || ""
            ).toLowerCase();


        if (PLATFORM_LABELS[platform]) {
            return platform;
        }


        return String(
            item?.session_id || ""
        ).includes("claude.ai/")
            ? "claude"
            : "chatgpt";
    }


    function platformLabel(
        item
    ) {

        return PLATFORM_LABELS[
            platformOf(item)
        ];
    }


    function titleOf(
        item
    ) {

        const title =
            String(
                item?.title || ""
            )
                .replace(/\s+/g, " ")
                .trim();


        return title || "Untitled conversation";
    }


    function chunkKey(
        result
    ) {

        return `${result.session_id}#${result.chunk_index}#${result.distance}`;
    }


    // Embeddings from all-MiniLM-L6-v2 are unit length, so the
    // squared L2 distance ChromaDB returns maps to cosine
    // similarity as 1 - d / 2.
    function matchPercent(
        distance
    ) {

        if (
            typeof distance !== "number" ||
            Number.isNaN(distance)
        ) {
            return null;
        }


        const similarity =
            1 - distance / 2;


        return Math.round(
            Math.max(
                0,
                Math.min(
                    1,
                    similarity
                )
            ) * 100
        );
    }


    function make(
        tag,
        className,
        text
    ) {

        const element =
            document.createElement(
                tag
            );


        if (className) {
            element.className = className;
        }


        if (
            text !== undefined &&
            text !== null
        ) {
            element.textContent = text;
        }


        return element;
    }


    function showStatus(
        message,
        type = "success"
    ) {

        if (!els.status) {
            return;
        }


        els.status.textContent =
            message;


        els.status.className =
            `result show ${type}`;
    }


    function hideStatus() {

        if (!els.status) {
            return;
        }


        els.status.className =
            "result";


        els.status.textContent =
            "";
    }


    function setBusy(
        busy
    ) {

        state.busy = busy;


        els.loading?.classList.toggle(
            "show",
            busy
        );


        [
            els.searchBtn,
            els.injectBtn,
            els.buildBtn,
            els.previewInjectBtn
        ].forEach(
            (button) => {

                if (button) {
                    button.disabled = busy;
                }
            }
        );
    }


    function getPrompt() {

        if (
            window.CheelChat?.getCurrentPromptFromTab
        ) {
            return window.CheelChat.getCurrentPromptFromTab();
        }


        return Promise.resolve("");
    }


    function inject(
        text
    ) {

        if (
            window.CheelChat?.injectIntoChat
        ) {
            return window.CheelChat.injectIntoChat(text);
        }


        return Promise.resolve(false);
    }


    // ========================================================
    // CHAT LIST (checkboxes)
    // ========================================================

    function searchableSessions() {

        return state.sessions.filter(
            (session) =>
                session &&
                session.session_id &&
                session.has_embeddings
        );
    }


    function renderChatList() {

        const list =
            els.chatList;


        if (!list) {
            return;
        }


        list.replaceChildren();


        if (state.sessionsError) {

            list.appendChild(
                make(
                    "div",
                    "mc-empty",
                    BACKEND_DOWN_MESSAGE
                )
            );

            return;
        }


        const sessions =
            searchableSessions();


        if (!sessions.length) {

            list.appendChild(
                make(
                    "div",
                    "mc-empty",
                    "No indexed chats yet. Turn capture on and chat first."
                )
            );

            return;
        }


        sessions.forEach(
            (session) => {

                const label =
                    make(
                        "label",
                        "mc-chat-item"
                    );


                const checkbox =
                    make(
                        "input"
                    );


                checkbox.type =
                    "checkbox";


                checkbox.checked =
                    state.selectedIds.has(
                        session.session_id
                    );


                checkbox.addEventListener(
                    "change",
                    () => {

                        if (checkbox.checked) {

                            state.selectedIds.add(
                                session.session_id
                            );

                        } else {

                            state.selectedIds.delete(
                                session.session_id
                            );
                        }
                    }
                );


                const title =
                    make(
                        "span",
                        "mc-chat-title",
                        titleOf(session)
                    );


                title.title =
                    titleOf(session);


                label.append(
                    checkbox,
                    title,
                    make(
                        "span",
                        "platform-badge",
                        platformLabel(session)
                    )
                );


                list.appendChild(
                    label
                );
            }
        );
    }


    function setScope(
        scope
    ) {

        state.scope =
            scope === "selected"
                ? "selected"
                : "all";


        els.scope
            ?.querySelectorAll(
                "button[data-scope]"
            )
            .forEach(
                (button) => {

                    button.classList.toggle(
                        "active",
                        button.dataset.scope === state.scope
                    );
                }
            );


        els.chatList?.classList.toggle(
            "show",
            state.scope === "selected"
        );
    }


    // ========================================================
    // RESULTS
    // ========================================================

    function groupResults(
        results
    ) {

        const groups =
            new Map();


        // Results arrive sorted by distance, so groups end up
        // ordered by their best match.
        results.forEach(
            (result) => {

                if (
                    !groups.has(
                        result.session_id
                    )
                ) {

                    groups.set(
                        result.session_id,
                        {
                            session_id:
                                result.session_id,

                            title:
                                result.title,

                            platform:
                                result.platform,

                            chunks:
                                []
                        }
                    );
                }


                groups
                    .get(result.session_id)
                    .chunks.push(result);
            }
        );


        return Array.from(
            groups.values()
        );
    }


    function renderResults() {

        const container =
            els.results;


        if (!container) {
            return;
        }


        container.replaceChildren();


        const hasResults =
            state.results.length > 0;


        els.actions?.classList.toggle(
            "show",
            hasResults
        );


        if (!hasResults) {

            els.preview?.classList.remove(
                "show"
            );

            return;
        }


        groupResults(
            state.results
        ).forEach(
            (group) => {

                const box =
                    make(
                        "div",
                        "mc-group"
                    );


                const header =
                    make(
                        "div",
                        "mc-group-title"
                    );


                const title =
                    make(
                        "span",
                        "mc-chat-title",
                        titleOf(group)
                    );


                title.title =
                    titleOf(group);


                header.append(
                    title,
                    make(
                        "span",
                        "platform-badge",
                        platformLabel(group)
                    )
                );


                box.appendChild(
                    header
                );


                group.chunks.forEach(
                    (chunk) => {

                        box.appendChild(
                            renderChunk(chunk)
                        );
                    }
                );


                container.appendChild(
                    box
                );
            }
        );
    }


    function renderChunk(
        chunk
    ) {

        const key =
            chunkKey(chunk);


        const row =
            make(
                "div",
                "mc-chunk"
            );


        const checkbox =
            make(
                "input"
            );


        checkbox.type =
            "checkbox";


        checkbox.checked =
            !state.excluded.has(key);


        checkbox.setAttribute(
            "aria-label",
            "Include this chunk"
        );


        checkbox.addEventListener(
            "change",
            () => {

                if (checkbox.checked) {
                    state.excluded.delete(key);
                } else {
                    state.excluded.add(key);
                }
            }
        );


        const body =
            make(
                "div",
                "mc-chunk-body"
            );


        const snippet =
            make(
                "p",
                "mc-snippet",
                String(
                    chunk.chunk_text || ""
                ).trim()
            );


        snippet.title =
            "Click to expand";


        snippet.addEventListener(
            "click",
            () => {

                snippet.classList.toggle(
                    "expanded"
                );
            }
        );


        const percent =
            matchPercent(
                chunk.distance
            );


        const score =
            make(
                "div",
                "mc-score",
                percent === null
                    ? "Score unavailable"
                    : `${percent}% match · distance ${Number(chunk.distance).toFixed(3)}`
            );


        body.append(
            snippet,
            score
        );


        row.append(
            checkbox,
            body
        );


        return row;
    }


    function checkedChunks() {

        // Same order as on screen: grouped by chat, best first.
        const ordered = [];


        groupResults(
            state.results
        ).forEach(
            (group) => {

                group.chunks.forEach(
                    (chunk) => {

                        if (
                            !state.excluded.has(
                                chunkKey(chunk)
                            ) &&
                            String(
                                chunk.chunk_text || ""
                            ).trim()
                        ) {
                            ordered.push(chunk);
                        }
                    }
                );
            }
        );


        return ordered;
    }


    // ========================================================
    // PROMPT BUILDER (deterministic)
    // ========================================================

    function buildOptimizedPrompt(
        chunks,
        question
    ) {

        const parts = [
            PROMPT_INTRO
        ];


        chunks.forEach(
            (chunk, index) => {

                parts.push(
                    `Source ${index + 1} (${platformLabel(chunk)} - "${titleOf(chunk)}"):\n` +
                    String(
                        chunk.chunk_text || ""
                    ).trim()
                );
            }
        );


        parts.push(
            `Current question: ${String(question || "").trim()}`
        );


        return parts.join(
            "\n\n"
        );
    }


    // A chat box that already holds a prompt built by CheelChat
    // must never be re-used as the "current question".
    function looksLikeInjectedPrompt(
        text
    ) {

        return /^Use the following relevant context from (my previous conversations|the selected previous conversation)/i.test(
            String(text || "").trim()
        );
    }


    async function resolveQuestion() {

        const typed =
            String(
                await getPrompt() || ""
            ).trim();


        // A fresh question typed after the search wins.
        // Otherwise use the question captured when the search
        // ran (the chat box may now hold an injected prompt).
        if (
            typed &&
            !looksLikeInjectedPrompt(typed)
        ) {
            return typed;
        }


        return (
            state.question ||
            state.lastQuery
        );
    }


    async function preparePrompt() {

        const chunks =
            checkedChunks();


        if (!chunks.length) {

            showStatus(
                "Tick at least one chunk to include.",
                "error"
            );

            return "";
        }


        const question =
            await resolveQuestion();


        if (!question) {

            showStatus(
                "Type your question in the chat input box first.",
                "error"
            );

            return "";
        }


        return buildOptimizedPrompt(
            chunks,
            question
        );
    }


    // ========================================================
    // SEARCH
    // ========================================================

    async function runSearch() {

        if (state.busy) {
            return;
        }


        hideStatus();


        let query =
            String(
                els.query?.value || ""
            ).trim();


        let chatBoxText =
            String(
                await getPrompt() || ""
            ).trim();


        if (
            looksLikeInjectedPrompt(
                chatBoxText
            )
        ) {
            chatBoxText = "";
        }


        if (!query) {

            query =
                chatBoxText;
        }


        if (!query) {

            showStatus(
                "Type something to search for, or type your question in the chat box.",
                "error"
            );

            return;
        }


        let sessionIds =
            null;


        if (
            state.scope === "selected"
        ) {

            sessionIds =
                Array.from(
                    state.selectedIds
                );


            if (!sessionIds.length) {

                showStatus(
                    "Select at least one chat, or switch to All chats.",
                    "error"
                );

                return;
            }
        }


        const nResults =
            parseInt(
                els.count?.value,
                10
            ) || 3;


        setBusy(
            true
        );


        try {

            let response;


            try {

                response =
                    await fetch(
                        `${backendUrl()}/retrieve`,
                        {
                            method:
                                "POST",

                            headers: {
                                "Content-Type":
                                    "application/json"
                            },

                            body:
                                JSON.stringify({
                                    query:
                                        query,

                                    session_ids:
                                        sessionIds,

                                    n_results:
                                        nResults
                                })
                        }
                    );

            } catch (networkError) {

                console.error(
                    "[CheelChat] Search request failed:",
                    networkError
                );


                state.results = [];

                renderResults();


                showStatus(
                    BACKEND_DOWN_MESSAGE,
                    "error"
                );

                return;
            }


            if (!response.ok) {

                throw new Error(
                    `Backend returned ${response.status}`
                );
            }


            const data =
                await response.json();


            state.lastQuery =
                query;


            state.question =
                chatBoxText ||
                query;


            state.results =
                Array.isArray(
                    data.results
                )
                    ? data.results
                    : [];


            state.excluded.clear();


            els.preview?.classList.remove(
                "show"
            );


            renderResults();


            if (!state.results.length) {

                showStatus(
                    data.message ||
                    "No relevant context was found.",
                    "error"
                );

                return;
            }


            const chatCount =
                new Set(
                    state.results.map(
                        (item) => item.session_id
                    )
                ).size;


            showStatus(
                `Found ${state.results.length} ${state.results.length === 1 ? "chunk" : "chunks"} in ${chatCount} ${chatCount === 1 ? "chat" : "chats"}.`,
                "success"
            );

        } catch (error) {

            console.error(
                "[CheelChat] Search error:",
                error
            );


            showStatus(
                `Search failed: ${error.message}`,
                "error"
            );

        } finally {

            setBusy(
                false
            );
        }
    }


    // ========================================================
    // ACTIONS
    // ========================================================

    async function injectText(
        text
    ) {

        if (!text) {
            return;
        }


        setBusy(
            true
        );


        try {

            const injected =
                await inject(
                    text
                );


            if (injected) {

                showStatus(
                    "✓ Context injected into the chat box. Review it, then send.",
                    "success"
                );

            } else {

                showStatus(
                    window.CheelChat?.tabNeedsRefresh?.()
                        ? "Refresh the chat tab (F5) and try again, or use Copy."
                        : "Could not reach the chat input box. Open a ChatGPT or Claude tab and refresh it, or use Copy.",
                    "error"
                );
            }

        } finally {

            setBusy(
                false
            );
        }
    }


    async function onInjectClick() {

        hideStatus();


        const text =
            await preparePrompt();


        await injectText(
            text
        );
    }


    async function onBuildClick() {

        hideStatus();


        const text =
            await preparePrompt();


        if (!text) {
            return;
        }


        if (els.previewText) {
            els.previewText.value = text;
        }


        els.preview?.classList.add(
            "show"
        );


        els.previewText?.focus();
    }


    async function onCopyClick() {

        const text =
            els.previewText?.value || "";


        if (!text) {
            return;
        }


        try {

            await navigator.clipboard.writeText(
                text
            );

        } catch (error) {

            els.previewText.select();

            document.execCommand(
                "copy"
            );
        }


        showStatus(
            "✓ Prompt copied to the clipboard.",
            "success"
        );
    }


    async function onPreviewInjectClick() {

        hideStatus();


        await injectText(
            String(
                els.previewText?.value || ""
            ).trim()
        );
    }


    // ========================================================
    // SESSIONS FROM popup.js
    // ========================================================

    window.addEventListener(
        "cheelchat:sessions",
        (event) => {

            const detail =
                event.detail || {};


            state.sessions =
                Array.isArray(
                    detail.sessions
                )
                    ? detail.sessions
                    : [];


            state.sessionsError =
                detail.error || "";


            // Drop selections for chats that no longer exist.
            const known =
                new Set(
                    state.sessions.map(
                        (session) => session.session_id
                    )
                );


            Array.from(
                state.selectedIds
            ).forEach(
                (id) => {

                    if (!known.has(id)) {
                        state.selectedIds.delete(id);
                    }
                }
            );


            renderChatList();


            if (state.sessionsError) {

                showStatus(
                    BACKEND_DOWN_MESSAGE,
                    "error"
                );
            }
        }
    );


    // ========================================================
    // INIT
    // ========================================================

    document.addEventListener(
        "DOMContentLoaded",
        () => {

            els = {
                query: document.getElementById("mcQuery"),
                searchBtn: document.getElementById("mcSearchBtn"),
                scope: document.getElementById("mcScope"),
                count: document.getElementById("mcCount"),
                chatList: document.getElementById("mcChatList"),
                loading: document.getElementById("mcLoading"),
                results: document.getElementById("mcResults"),
                actions: document.getElementById("mcActions"),
                injectBtn: document.getElementById("mcInjectBtn"),
                buildBtn: document.getElementById("mcBuildBtn"),
                preview: document.getElementById("mcPreview"),
                previewText: document.getElementById("mcPreviewText"),
                copyBtn: document.getElementById("mcCopyBtn"),
                previewInjectBtn: document.getElementById("mcPreviewInjectBtn"),
                status: document.getElementById("mcStatus")
            };


            if (!els.query) {
                return;
            }


            els.searchBtn?.addEventListener(
                "click",
                runSearch
            );


            els.query.addEventListener(
                "keydown",
                (event) => {

                    if (
                        event.key === "Enter" &&
                        !event.isComposing
                    ) {

                        event.preventDefault();

                        runSearch();
                    }
                }
            );


            els.scope?.addEventListener(
                "click",
                (event) => {

                    const button =
                        event.target.closest(
                            "button[data-scope]"
                        );


                    if (button) {

                        setScope(
                            button.dataset.scope
                        );


                        // Refresh the list so a backend that was
                        // down earlier is picked up again.
                        if (
                            button.dataset.scope === "selected" &&
                            window.CheelChat?.reloadSessions
                        ) {

                            hideStatus();

                            window.CheelChat.reloadSessions();
                        }
                    }
                }
            );


            els.injectBtn?.addEventListener(
                "click",
                onInjectClick
            );


            els.buildBtn?.addEventListener(
                "click",
                onBuildClick
            );


            els.copyBtn?.addEventListener(
                "click",
                onCopyClick
            );


            els.previewInjectBtn?.addEventListener(
                "click",
                onPreviewInjectClick
            );


            setScope(
                "all"
            );


            renderChatList();
        }
    );

})();
