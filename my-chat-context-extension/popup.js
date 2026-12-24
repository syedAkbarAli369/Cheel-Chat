// ============================================================
// CHEELCHAT POPUP
// ============================================================

document.addEventListener(
    "DOMContentLoaded",
    () => {

        // ====================================================
        // ELEMENTS
        // ====================================================

        const toggleBtn =
            document.getElementById(
                "toggleBtn"
            );

        const recoverBtn =
            document.getElementById(
                "recoverBtn"
            );

        const moreContextBtn =
            document.getElementById(
                "moreContextBtn"
            );

        const statusText =
            document.getElementById(
                "statusText"
            );

        const statusDot =
            document.getElementById(
                "statusDot"
            );

        const msgCount =
            document.getElementById(
                "msgCount"
            );

        const sessionDropdown =
            document.getElementById(
                "sessionDropdown"
            );

        const searchInput =
            document.getElementById(
                "searchInput"
            );

        const platformFilter =
            document.getElementById(
                "platformFilter"
            );

        const sessionPreview =
            document.getElementById(
                "sessionPreview"
            );

        const previewTitle =
            document.getElementById(
                "previewTitle"
            );

        const previewMeta =
            document.getElementById(
                "previewMeta"
            );

        const loading =
            document.getElementById(
                "loading"
            );

        const result =
            document.getElementById(
                "result"
            );


        // ====================================================
        // CONFIG
        // ====================================================

        const BACKEND_URL =
            "http://127.0.0.1:8000";


        let sessions = [];

        let activePlatform = "all";


        // ====================================================
        // PLATFORM HELPERS
        // ====================================================

        const PLATFORM_LABELS = {
            chatgpt: "ChatGPT",
            claude: "Claude"
        };


        function getSessionPlatform(
            session
        ) {

            const platform =
                String(
                    session?.platform || ""
                ).toLowerCase();


            if (PLATFORM_LABELS[platform]) {
                return platform;
            }


            // Older backend responses have no platform field.
            return String(
                session?.session_id || ""
            ).includes("claude.ai/")
                ? "claude"
                : "chatgpt";
        }


        // ====================================================
        // UI HELPERS
        // ====================================================

        function showResult(
            message,
            type = "success"
        ) {

            if (!result) {
                return;
            }

            result.textContent =
                message;

            result.className =
                `result show ${type}`;
        }


        function hideResult() {

            if (!result) {
                return;
            }

            result.className =
                "result";

            result.textContent =
                "";
        }


        function setLoading(
            isLoading
        ) {

            if (!loading) {
                return;
            }


            if (isLoading) {

                loading.classList.add(
                    "show"
                );

            } else {

                loading.classList.remove(
                    "show"
                );
            }


            if (recoverBtn) {
                recoverBtn.disabled =
                    isLoading;
            }


            if (moreContextBtn) {
                moreContextBtn.disabled =
                    isLoading;
            }
        }


        // ====================================================
        // STORAGE STATE
        // ====================================================

        function loadState() {

            chrome.storage.local.get(
                [
                    "enabled",
                    "current_message_count"
                ],
                (data) => {

                    const enabled =
                        data.enabled === true;


                    const count =
                        data.current_message_count ||
                        0;


                    updateUI(
                        enabled,
                        count
                    );
                }
            );
        }


        function updateUI(
            enabled,
            count
        ) {

            if (enabled) {

                if (toggleBtn) {
                    toggleBtn.textContent =
                        "⏹ Turn OFF";
                }


                if (statusText) {
                    statusText.textContent =
                        "ON";
                }


                if (statusDot) {
                    statusDot.className =
                        "status-dot on";
                }

            } else {

                if (toggleBtn) {
                    toggleBtn.textContent =
                        "▶ Turn ON";
                }


                if (statusText) {
                    statusText.textContent =
                        "OFF";
                }


                if (statusDot) {
                    statusDot.className =
                        "status-dot off";
                }
            }


            if (msgCount) {

                msgCount.textContent =
                    `${count} msgs`;
            }
        }


        loadState();


        // ====================================================
        // STORAGE CHANGES
        // ====================================================

        chrome.storage.onChanged.addListener(
            (
                changes,
                namespace
            ) => {

                if (
                    namespace === "local" &&
                    changes.current_message_count
                ) {

                    const count =
                        changes
                            .current_message_count
                            .newValue ||
                        0;


                    if (msgCount) {

                        msgCount.textContent =
                            `${count} msgs`;
                    }
                }


                if (
                    namespace === "local" &&
                    changes.enabled
                ) {

                    updateUI(
                        changes.enabled.newValue === true,
                        parseInt(
                            msgCount?.textContent
                        ) || 0
                    );
                }
            }
        );


        // ====================================================
        // TOGGLE
        // ====================================================

        if (toggleBtn) {

            toggleBtn.addEventListener(
                "click",
                () => {

                    chrome.storage.local.get(
                        ["enabled"],
                        (data) => {

                            const newState =
                                !(
                                    data.enabled === true
                                );


                            chrome.storage.local.set(
                                {
                                    enabled:
                                        newState
                                },
                                () => {

                                    // content.js listens to the
                                    // storage change directly.
                                    updateUI(
                                        newState,
                                        parseInt(
                                            msgCount?.textContent
                                        ) || 0
                                    );
                                }
                            );
                        }
                    );
                }
            );
        }


        // ====================================================
        // CLEAN TITLE
        // ====================================================

        function cleanTitle(
            title
        ) {

            if (!title) {
                return "Untitled conversation";
            }


            title =
                String(title)
                    .replace(
                        /\s+/g,
                        " "
                    )
                    .trim();


            if (
                title.length > 70
            ) {

                return (
                    title
                        .slice(
                            0,
                            70
                        )
                        .trim() +
                    "..."
                );
            }


            return title;
        }


        // ====================================================
        // FORMAT DATE
        // ====================================================

        function formatDate(
            timestamp
        ) {

            if (!timestamp) {
                return "Unknown date";
            }


            const date =
                new Date(
                    timestamp
                );


            if (
                Number.isNaN(
                    date.getTime()
                )
            ) {

                return "Unknown date";
            }


            return date.toLocaleDateString(
                "en-US",
                {
                    month:
                        "short",

                    day:
                        "numeric",

                    year:
                        "numeric"
                }
            );
        }


        // ====================================================
        // RENDER SESSIONS
        // ====================================================

        function renderSessions(
            list
        ) {

            if (!sessionDropdown) {
                return;
            }


            sessionDropdown.innerHTML =
                "";


            const defaultOption =
                document.createElement(
                    "option"
                );


            defaultOption.value =
                "";


            defaultOption.textContent =
                "Select a conversation";


            sessionDropdown.appendChild(
                defaultOption
            );


            if (!list.length) {

                const emptyOption =
                    document.createElement(
                        "option"
                    );


                emptyOption.disabled =
                    true;


                emptyOption.textContent =
                    "No conversations found";


                sessionDropdown.appendChild(
                    emptyOption
                );


                return;
            }


            list.forEach(
                (
                    session
                ) => {

                    const option =
                        document.createElement(
                            "option"
                        );


                    // ------------------------------------------------
                    // The actual ChatGPT conversation ID remains the
                    // value.
                    // ------------------------------------------------

                    option.value =
                        session.session_id;


                    // ------------------------------------------------
                    // IMPORTANT:
                    //
                    // Only show the conversation title.
                    //
                    // Do NOT append:
                    // "2 messages · Sep 3, 2026"
                    //
                    // This keeps the dropdown clean.
                    // ------------------------------------------------

                    option.textContent =
                        cleanTitle(
                            session.title
                        );


                    // Platform tag for the second platform;
                    // ChatGPT entries look exactly as before.
                    if (
                        getSessionPlatform(session) ===
                        "claude"
                    ) {

                        option.textContent +=
                            "  · Claude";
                    }


                    // Full title on hover.
                    option.title =
                        session.title ||
                        "";


                    sessionDropdown.appendChild(
                        option
                    );
                }
            );
        }


        // ====================================================
        // SHARE SESSIONS WITH THE MULTI-CHAT PANEL
        // ====================================================

        function publishSessions(
            list,
            error
        ) {

            window.dispatchEvent(
                new CustomEvent(
                    "cheelchat:sessions",
                    {
                        detail: {
                            sessions:
                                list.slice(),

                            error:
                                error
                        }
                    }
                )
            );
        }


        // ====================================================
        // LOAD SESSIONS FROM BACKEND
        // ====================================================

        async function loadSessions() {

            try {

                const response =
                    await fetch(
                        `${BACKEND_URL}/sessions`
                    );


                if (!response.ok) {

                    throw new Error(
                        `Server returned ${response.status}`
                    );
                }


                const data =
                    await response.json();


                sessions =
                    Array.isArray(
                        data.sessions
                    )
                        ? data.sessions
                        : [];


                // ------------------------------------------------
                // Newest-active-first. The backend already sorts
                // by last_seen descending, but we re-sort here too
                // as a defensive guarantee — this does not fight
                // the backend, it just re-confirms the same order.
                // ------------------------------------------------

                sessions.sort(
                    (
                        a,
                        b
                    ) =>
                        new Date(
                            b.timestamp
                        ) -
                        new Date(
                            a.timestamp
                        )
                );


                applyFilters();


                publishSessions(
                    sessions,
                    ""
                );


                console.log(
                    `[CheelChat] Loaded ${sessions.length} conversations.`
                );


            } catch (error) {

                console.error(
                    "[CheelChat] Failed to load sessions:",
                    error
                );


                publishSessions(
                    [],
                    "backend_unavailable"
                );


                if (
                    sessionDropdown
                ) {

                    sessionDropdown.innerHTML =
                        "";


                    const option =
                        document.createElement(
                            "option"
                        );


                    option.value =
                        "";


                    option.textContent =
                        "Backend unavailable";


                    sessionDropdown.appendChild(
                        option
                    );
                }
            }
        }


        // ====================================================
        // ASK ACTIVE CHATGPT TAB TO SCAN ALL HISTORY
        // ====================================================

        function syncChatGPTHistoryFromActiveTab() {

            return new Promise(
                (
                    resolve
                ) => {

                    chrome.tabs.query(
                        {
                            active:
                                true,

                            currentWindow:
                                true
                        },
                        (
                            tabs
                        ) => {

                            if (
                                !tabs ||
                                !tabs.length
                            ) {

                                resolve(
                                    {
                                        status:
                                            "no_tab",

                                        count:
                                            0
                                    }
                                );

                                return;
                            }


                            const tab =
                                tabs[0];


                            chrome.tabs.sendMessage(
                                tab.id,
                                {
                                    type:
                                        "syncHistory"
                                },
                                (
                                    response
                                ) => {

                                    if (
                                        chrome.runtime.lastError
                                    ) {

                                        // Expected on tabs where
                                        // content.js is not running:
                                        // not a chat page, or a chat
                                        // tab opened before the
                                        // extension was (re)loaded.
                                        console.log(
                                            "[CheelChat] Could not trigger history scan:",
                                            chrome.runtime.lastError.message
                                        );


                                        resolve(
                                            {
                                                status:
                                                    "content_script_unavailable",

                                                chat_tab:
                                                    isChatTabUrl(
                                                        tab.url
                                                    ),

                                                count:
                                                    0
                                            }
                                        );


                                        return;
                                    }


                                    resolve(
                                        response ||
                                        {
                                            status:
                                                "unknown",

                                            count:
                                                0
                                        }
                                    );
                                }
                            );
                        }
                    );
                }
            );
        }


        // Pages where content.js runs (see manifest.json).
        function isChatTabUrl(
            url
        ) {

            return /^https:\/\/(chat\.openai\.com|chatgpt\.com|claude\.ai)\//.test(
                url || ""
            );
        }


        function wait(
            ms
        ) {

            return new Promise(
                (resolve) =>
                    setTimeout(
                        resolve,
                        ms
                    )
            );
        }


        // ====================================================
        // INITIAL HISTORY LOAD
        // ====================================================

        async function initializeHistory() {

            setLoading(
                true
            );


            try {

                // First load whatever is already stored.
                await loadSessions();


                // Then ask ChatGPT to scan its sidebar.
                const scanResult =
                    await syncChatGPTHistoryFromActiveTab();


                console.log(
                    "[CheelChat] History scan result:",
                    scanResult
                );


                if (
                    scanResult.status ===
                    "content_script_unavailable"
                ) {

                    showResult(
                        scanResult.chat_tab
                            ? "CheelChat is not running in this tab yet. Press F5 on the chat tab, then open this popup again."
                            : "Open a ChatGPT or Claude chat in this tab to capture messages.",
                        "error"
                    );
                }


                // The titles travel content.js -> background
                // -> FastAPI. Reload once shortly after, and
                // again later if nothing new had arrived yet.
                const countBefore =
                    sessions.length;


                await wait(
                    900
                );


                await loadSessions();


                if (
                    sessions.length === countBefore
                ) {

                    await wait(
                        2000
                    );


                    await loadSessions();
                }


            } finally {

                setLoading(
                    false
                );
            }
        }


        initializeHistory();


        // ====================================================
        // FILTERS (SEARCH + PLATFORM)
        // ====================================================

        function applyFilters() {

            const search =
                (
                    searchInput?.value ||
                    ""
                )
                    .trim()
                    .toLowerCase();


            const filtered =
                sessions.filter(
                    (
                        session
                    ) => {

                        if (
                            activePlatform !== "all" &&
                            getSessionPlatform(session) !==
                                activePlatform
                        ) {
                            return false;
                        }


                        if (!search) {
                            return true;
                        }


                        const title =
                            (
                                session.title ||
                                ""
                            ).toLowerCase();


                        return title.includes(
                            search
                        );
                    }
                );


            renderSessions(
                filtered
            );


            // Keep the preview in sync if the selected
            // conversation was filtered out.
            if (
                sessionDropdown &&
                !sessionDropdown.value &&
                sessionPreview
            ) {

                sessionPreview.classList.remove(
                    "show"
                );
            }
        }


        // ====================================================
        // SEARCH
        // ====================================================

        if (searchInput) {

            searchInput.addEventListener(
                "input",
                applyFilters
            );
        }


        // ====================================================
        // PLATFORM FILTER
        // ====================================================

        if (platformFilter) {

            platformFilter.addEventListener(
                "click",
                (event) => {

                    const button =
                        event.target.closest(
                            "button[data-platform]"
                        );


                    if (!button) {
                        return;
                    }


                    activePlatform =
                        button.dataset.platform ||
                        "all";


                    platformFilter
                        .querySelectorAll(
                            "button[data-platform]"
                        )
                        .forEach(
                            (item) => {

                                item.classList.toggle(
                                    "active",
                                    item === button
                                );
                            }
                        );


                    applyFilters();
                }
            );
        }


        // ====================================================
        // SESSION SELECTION
        // ====================================================

        if (sessionDropdown) {

            sessionDropdown.addEventListener(
                "change",
                () => {

                    hideResult();


                    const selectedId =
                        sessionDropdown.value;


                    if (!selectedId) {

                        if (
                            sessionPreview
                        ) {

                            sessionPreview.classList.remove(
                                "show"
                            );
                        }

                        return;
                    }


                    const session =
                        sessions.find(
                            (
                                item
                            ) =>
                                item.session_id ===
                                selectedId
                        );


                    if (!session) {
                        return;
                    }


                    if (previewTitle) {

                        previewTitle.textContent =
                            cleanTitle(
                                session.title
                            );


                        const badge =
                            document.createElement(
                                "span"
                            );


                        badge.className =
                            "platform-badge";


                        badge.textContent =
                            PLATFORM_LABELS[
                                getSessionPlatform(session)
                            ];


                        previewTitle.appendChild(
                            badge
                        );
                    }


                    if (previewMeta) {

                        if (
                            session.has_embeddings
                        ) {

                            previewMeta.textContent =
                                "✓ Indexed — context is available";

                        } else {

                            previewMeta.textContent =
                                "○ Not indexed yet — open this conversation to capture its context";
                        }
                    }


                    if (
                        sessionPreview
                    ) {

                        sessionPreview.classList.add(
                            "show"
                        );
                    }
                }
            );
        }


        // ====================================================
        // GET CURRENT PROMPT
        // ====================================================

        // Set when the chat tab did not answer, for example
        // because it was open before the extension was loaded.
        let lastTabError =
            "";


        function tabNeedsRefresh() {

            return /Receiving end does not exist|Could not establish connection/i.test(
                lastTabError
            );
        }


        function getCurrentPromptFromTab() {

            return new Promise(
                (
                    resolve
                ) => {

                    chrome.tabs.query(
                        {
                            active:
                                true,

                            currentWindow:
                                true
                        },
                        (
                            tabs
                        ) => {

                            if (
                                !tabs ||
                                !tabs.length
                            ) {

                                resolve(
                                    ""
                                );

                                return;
                            }


                            chrome.tabs.sendMessage(
                                tabs[0].id,
                                {
                                    type:
                                        "getPrompt"
                                },
                                (
                                    response
                                ) => {

                                    if (
                                        chrome.runtime.lastError
                                    ) {

                                        lastTabError =
                                            chrome.runtime.lastError.message ||
                                            "unknown";


                                        resolve(
                                            ""
                                        );

                                        return;
                                    }


                                    lastTabError =
                                        "";


                                    resolve(
                                        response?.prompt ||
                                        ""
                                    );
                                }
                            );
                        }
                    );
                }
            );
        }


        // ====================================================
        // INJECT INTO CHATGPT
        // ====================================================

        function injectIntoChat(
            text
        ) {

            return new Promise(
                (
                    resolve
                ) => {

                    chrome.tabs.query(
                        {
                            active:
                                true,

                            currentWindow:
                                true
                        },
                        (
                            tabs
                        ) => {

                            if (
                                !tabs ||
                                !tabs.length
                            ) {

                                resolve(
                                    false
                                );

                                return;
                            }


                            chrome.tabs.sendMessage(
                                tabs[0].id,
                                {
                                    type:
                                        "injectContext",

                                    text:
                                        text
                                },
                                (
                                    response
                                ) => {

                                    if (
                                        chrome.runtime.lastError
                                    ) {

                                        console.error(
                                            chrome.runtime.lastError.message
                                        );

                                        resolve(
                                            false
                                        );

                                        return;
                                    }


                                    resolve(
                                        Boolean(
                                            response &&
                                            response.success
                                        )
                                    );
                                }
                            );
                        }
                    );
                }
            );
        }


        // ====================================================
        // SHARED HELPERS FOR multichat.js
        // ====================================================

        window.CheelChat = {
            BACKEND_URL,
            getCurrentPromptFromTab,
            injectIntoChat,
            tabNeedsRefresh,
            reloadSessions:
                () => loadSessions()
        };


        // ====================================================
        // FORMAT CONTEXT
        // ====================================================

        function formatContext(
            chunks,
            currentPrompt
        ) {

            let text =
                "Use the following relevant context from the selected previous conversation to answer my current question.\n\n";


            let contextNumber =
                1;


            chunks.forEach(
                (
                    chunk
                ) => {

                    const chunkText =
                        (
                            chunk.chunk_text ||
                            chunk.text ||
                            chunk.content ||
                            ""
                        ).trim();


                    if (!chunkText) {
                        return;
                    }


                    text +=
                        `Previous context ${contextNumber}:\n`;

                    text +=
                        `${chunkText}\n\n`;


                    contextNumber++;
                }
            );


            text +=
                "Current question:\n";

            text +=
                currentPrompt.trim();


            return text;
        }


        // ====================================================
        // RECOVER CONTEXT
        // ====================================================

        async function recoverContext(
            isMore = false
        ) {

            hideResult();


            const sessionId =
                sessionDropdown?.value ||
                "";


            if (!sessionId) {

                showResult(
                    "Please select a conversation first.",
                    "error"
                );

                return;
            }


            const currentPrompt =
                await getCurrentPromptFromTab();


            if (
                !currentPrompt ||
                !currentPrompt.trim()
            ) {

                showResult(
                    tabNeedsRefresh()
                        ? "Refresh the chat tab (F5) and try again."
                        : "Type your question in the chat input box first.",
                    "error"
                );

                return;
            }


            setLoading(
                true
            );


            const button =
                isMore
                    ? moreContextBtn
                    : recoverBtn;


            const originalText =
                button?.textContent ||
                "Recover Context";


            if (button) {

                button.textContent =
                    "Searching...";
            }


            try {

                const response =
                    await fetch(
                        `${BACKEND_URL}/retrieve`,
                        {
                            method:
                                "POST",

                            headers:
                                {
                                    "Content-Type":
                                        "application/json"
                                },

                            body:
                                JSON.stringify(
                                    {
                                        session_id:
                                            sessionId,

                                        query:
                                            currentPrompt,

                                        n_results:
                                            isMore
                                                ? 6
                                                : 3
                                    }
                                )
                        }
                    );


                if (!response.ok) {

                    throw new Error(
                        `Backend returned ${response.status}`
                    );
                }


                const data =
                    await response.json();


                if (
                    !data.results ||
                    !data.results.length
                ) {

                    showResult(
                        data.message ||
                        "No relevant context was found in this conversation.",
                        "error"
                    );

                    return;
                }


                const formattedText =
                    formatContext(
                        data.results,
                        currentPrompt
                    );


                const injected =
                    await injectIntoChat(
                        formattedText
                    );


                if (!injected) {

                    showResult(
                        "Context was found, but the chat input box could not be updated. Try refreshing the page.",
                        "error"
                    );

                    return;
                }


                showResult(
                    `✓ ${data.results.length} relevant context ${
                        data.results.length === 1
                            ? "chunk"
                            : "chunks"
                    } recovered and injected.`,
                    "success"
                );


            } catch (error) {

                console.error(
                    "[CheelChat] Recover context error:",
                    error
                );


                showResult(
                    "Could not connect to CheelChat backend. Make sure FastAPI is running.",
                    "error"
                );


            } finally {

                setLoading(
                    false
                );


                if (button) {

                    button.textContent =
                        originalText;
                }
            }
        }


        // ====================================================
        // RECOVER BUTTON
        // ====================================================

        if (recoverBtn) {

            recoverBtn.addEventListener(
                "click",
                () => {

                    recoverContext(
                        false
                    );
                }
            );
        }


        // ====================================================
        // MORE CONTEXT BUTTON
        // ====================================================

        if (moreContextBtn) {

            moreContextBtn.addEventListener(
                "click",
                () => {

                    recoverContext(
                        true
                    );
                }
            );
        }


        console.log(
            "CheelChat popup loaded."
        );
    }
);