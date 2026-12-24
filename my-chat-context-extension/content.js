const DEBUG = true;

const processedMessages =
    new Set();

let isObserverActive = false;


// ============================================================
// LOGGING
// ============================================================

function log(...args) {

    if (DEBUG) {
        console.log(
            "[CheelChat]",
            ...args
        );
    }

}


// ============================================================
// PLATFORM DETECTION
// ============================================================

function detectPlatform() {

    const host =
        String(
            window.location.hostname || ""
        ).toLowerCase();


    if (host.includes("claude.ai")) {
        return "claude";
    }


    // chatgpt.com, chat.openai.com and anything else
    // keep the original behaviour.
    return "chatgpt";

}


const PLATFORM =
    detectPlatform();


function isClaudePlatform() {

    return PLATFORM === "claude";

}


// ============================================================
// SECOND PLATFORM HELPERS
//
// Every helper here is wrapped in try/catch and is only
// called from the second-platform branches, so the ChatGPT
// flow never depends on it.
// ============================================================

const CLAUDE_CHAT_PREFIX =
    "https://claude.ai/chat/";

const CLAUDE_USER_SELECTOR =
    '[data-testid="user-message"]';

// Tried in order; the first selector that matches anything
// is used, so nested matches are never counted twice.
const CLAUDE_ASSISTANT_SELECTORS = [
    ".font-claude-response",
    ".font-claude-message",
    '[data-cds="AssistantMessage"] [data-perf-reply-text]'
];

const CLAUDE_INPUT_SELECTOR =
    "div.ProseMirror";

// A reply is stored only after its text has stopped
// changing for this long (it streams in piece by piece).
const CLAUDE_STABLE_MS =
    2000;

const claudePendingReplies =
    new Map();

let claudeRecheckTimer =
    null;

const claudeLoggedSamples =
    new Set();


function resetClaudeCaptureState() {

    claudePendingReplies.clear();

    claudeLoggedSamples.clear();


    if (claudeRecheckTimer) {

        clearTimeout(
            claudeRecheckTimer
        );

        claudeRecheckTimer =
            null;

    }

}


function hashText(
    text
) {

    let hash =
        5381;


    const value =
        String(text || "");


    for (
        let i = 0;
        i < value.length;
        i++
    ) {

        hash =
            (
                (hash << 5) +
                hash +
                value.charCodeAt(i)
            ) | 0;

    }


    return (
        hash >>> 0
    ).toString(16);

}


function isElementVisible(
    element
) {

    if (!element) {
        return false;
    }


    const style =
        window.getComputedStyle(
            element
        );


    const rect =
        element.getBoundingClientRect();


    return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0
    );

}


function findClaudeInput() {

    try {

        const editors =
            document.querySelectorAll(
                CLAUDE_INPUT_SELECTOR
            );


        for (
            const editor of editors
        ) {

            if (
                editor.isContentEditable &&
                isElementVisible(editor)
            ) {
                return editor;
            }

        }


        if (
            editors.length > 0 &&
            editors[0].isContentEditable
        ) {
            return editors[0];
        }

    } catch (error) {

        log(
            "Input lookup error:",
            error
        );

    }


    return null;

}


function getClaudeConversationIdFromHref(
    href
) {

    const match =
        String(href || "").match(
            /\/chat\/([^/?#]+)/
        );


    return (
        match &&
        match[1]
    ) || "";

}


function isGenericClaudeTitle(
    title
) {

    const value =
        String(title || "")
            .trim()
            .toLowerCase();


    return (
        !value ||
        value === "claude"
    );

}


function getClaudeLinkTitle(
    link
) {

    if (!link) {
        return "";
    }


    // Use the first non-empty line so badges or menu
    // labels rendered inside the link are ignored.
    const text =
        String(
            link.innerText ||
            link.textContent ||
            ""
        )
            .split("\n")
            .map(
                (line) =>
                    cleanConversationTitle(line)
            )
            .find(Boolean) || "";


    if (
        text &&
        !isGenericClaudeTitle(text)
    ) {
        return text;
    }


    const attrTitle =
        cleanConversationTitle(
            link.getAttribute("title") ||
            link.getAttribute("aria-label") ||
            ""
        );


    if (
        attrTitle &&
        !isGenericClaudeTitle(attrTitle)
    ) {
        return attrTitle;
    }


    return "";

}


function getClaudeDocumentTitle() {

    const title =
        cleanConversationTitle(
            document.title || ""
        )
            .replace(
                /\s*[-–—|]\s*Claude\s*$/i,
                ""
            )
            .trim();


    return isGenericClaudeTitle(title)
        ? ""
        : title;

}


function getClaudeConversationTitle() {

    try {

        const conversationId =
            getCurrentConversationId();


        if (!conversationId) {
            return "";
        }


        const links =
            document.querySelectorAll(
                'a[href*="/chat/"]'
            );


        for (
            const link of links
        ) {

            const id =
                getClaudeConversationIdFromHref(
                    link.getAttribute("href") || ""
                );


            if (id !== conversationId) {
                continue;
            }


            const title =
                getClaudeLinkTitle(
                    link
                );


            if (title) {
                return title;
            }

        }


        return getClaudeDocumentTitle();

    } catch (error) {

        log(
            "Title lookup error:",
            error
        );


        return "";

    }

}


function syncClaudeVisibleHistory() {

    try {

        const found =
            new Map();


        const links =
            document.querySelectorAll(
                'a[href*="/chat/"]'
            );


        links.forEach(
            (link) => {

                const id =
                    getClaudeConversationIdFromHref(
                        link.getAttribute("href") || ""
                    );


                if (
                    !id ||
                    found.has(id)
                ) {
                    return;
                }


                const title =
                    getClaudeLinkTitle(
                        link
                    );


                if (!title) {
                    return;
                }


                found.set(
                    id,
                    {
                        conversation_id:
                            id,

                        session_id:
                            CLAUDE_CHAT_PREFIX + id,

                        title:
                            title,

                        platform:
                            "claude",

                        sidebar_order:
                            found.size
                    }
                );

            }
        );


        const list =
            Array.from(
                found.values()
            );


        sendConversationTitles(
            list
        );


        log(
            `Sidebar synced: ${list.length} conversations.`
        );

    } catch (error) {

        console.error(
            "[CheelChat] Sidebar sync error:",
            error
        );

    }

}


function findClaudeAssistantElements() {

    for (
        const selector of CLAUDE_ASSISTANT_SELECTORS
    ) {

        try {

            const elements =
                document.querySelectorAll(
                    selector
                );


            if (elements.length > 0) {

                return Array.from(
                    elements
                );

            }

        } catch (error) {

            log(
                "Selector error:",
                selector,
                error
            );

        }

    }


    return [];

}


function getClaudeMessageKey(
    element,
    role,
    index,
    content
) {

    const owner =
        element.closest(
            "[data-message-id]"
        );


    const domId =
        owner
            ? owner.getAttribute(
                "data-message-id"
            )
            : "";


    if (domId) {

        return (
            `${role}:${domId}`
        );

    }


    return (
        `${role}:${index}:${hashText(content)}`
    );

}


function sendClaudeMessage(
    sessionId,
    element,
    role,
    index,
    content
) {

    const key =
        getClaudeMessageKey(
            element,
            role,
            index,
            content
        );


    if (
        processedMessages.has(key)
    ) {
        return false;
    }


    processedMessages.add(
        key
    );


    sendToBackground(
        {
            session_id:
                sessionId,

            title:
                getConversationTitle(),

            role:
                role,

            content:
                content,

            message_key:
                key,

            platform:
                "claude"
        }
    );


    return true;

}


function scheduleClaudeRecheck() {

    if (claudeRecheckTimer) {
        return;
    }


    claudeRecheckTimer =
        setTimeout(
            () => {

                claudeRecheckTimer =
                    null;

                captureAllMessages();

            },
            CLAUDE_STABLE_MS + 150
        );

}


function captureClaudeMessages(
    sessionId
) {

    try {

        const userElements =
            Array.from(
                document.querySelectorAll(
                    CLAUDE_USER_SELECTOR
                )
            );


        const assistantElements =
            findClaudeAssistantElements();


        log(
            `Found ${userElements.length} user and ${assistantElements.length} assistant messages.`
        );


        if (
            userElements.length === 0 ||
            assistantElements.length === 0
        ) {

            const kind =
                userElements.length === 0 &&
                assistantElements.length === 0
                    ? "messages"
                    : userElements.length === 0
                        ? "user messages"
                        : "assistant messages";


            // One sample per kind per page keeps the console
            // readable while the observer keeps firing.
            if (
                !claudeLoggedSamples.has(kind)
            ) {

                claudeLoggedSamples.add(
                    kind
                );


                const main =
                    document.querySelector("main");


                log(
                    `No ${kind} matched. DOM sample:`,
                    main
                        ? main.innerHTML.slice(0, 1500)
                        : "(no <main> element)"
                );

            }

        }


        let newMessagesFound =
            0;


        userElements.forEach(
            (
                element,
                index
            ) => {

                const content =
                    (
                        element.innerText ||
                        element.textContent ||
                        ""
                    ).trim();


                if (!content) {
                    return;
                }


                if (
                    sendClaudeMessage(
                        sessionId,
                        element,
                        "user",
                        index,
                        content
                    )
                ) {
                    newMessagesFound++;
                }

            }
        );


        const now =
            Date.now();


        let waiting =
            false;


        assistantElements.forEach(
            (
                element,
                index
            ) => {

                const content =
                    (
                        element.innerText ||
                        element.textContent ||
                        ""
                    ).trim();


                if (!content) {
                    return;
                }


                const pending =
                    claudePendingReplies.get(
                        index
                    );


                // Text still changing: remember it and look
                // again once it has settled.
                if (
                    !pending ||
                    pending.text !== content
                ) {

                    claudePendingReplies.set(
                        index,
                        {
                            text:
                                content,

                            since:
                                now
                        }
                    );


                    waiting =
                        true;


                    return;

                }


                if (
                    now - pending.since <
                    CLAUDE_STABLE_MS
                ) {

                    waiting =
                        true;


                    return;

                }


                if (
                    sendClaudeMessage(
                        sessionId,
                        element,
                        "assistant",
                        index,
                        content
                    )
                ) {
                    newMessagesFound++;
                }

            }
        );


        if (waiting) {

            scheduleClaudeRecheck();

        }


        if (
            newMessagesFound > 0
        ) {

            log(
                `Captured ${newMessagesFound} new message(s).`
            );

        }

    } catch (error) {

        console.error(
            "[CheelChat] Capture error:",
            error
        );

    }

}


// ============================================================
// STORAGE
// ============================================================

function isStorageAvailable() {

    return (
        typeof chrome !== "undefined" &&
        chrome.storage &&
        chrome.storage.local
    );

}


function isExtensionEnabled() {

    return new Promise(
        (resolve) => {

            if (!isStorageAvailable()) {

                resolve(true);

                return;

            }


            chrome.storage.local.get(
                ["enabled"],
                (result) => {

                    if (
                        chrome.runtime.lastError
                    ) {

                        resolve(true);

                        return;

                    }


                    resolve(
                        result.enabled === true
                    );

                }
            );

        }
    );

}


// ============================================================
// BACKGROUND MESSAGE
// ============================================================

function sendToBackground(
    payload
) {

    if (
        typeof chrome === "undefined" ||
        !chrome.runtime ||
        !chrome.runtime.sendMessage
    ) {
        return;
    }


    try {

        chrome.runtime.sendMessage(
            {
                type: "newMessage",
                payload: {
                    ...payload,
                    platform:
                        payload.platform ||
                        PLATFORM
                }
            },
            () => {

                if (
                    chrome.runtime.lastError
                ) {
                    // Ignore disconnected popup/background
                }

            }
        );

    } catch (error) {

        log(
            "Background message error:",
            error
        );

    }

}


// ============================================================
// FIND CHATGPT INPUT
// ============================================================

function findChatInput() {

    if (isClaudePlatform()) {

        const editor =
            findClaudeInput();


        if (editor) {
            return editor;
        }

    }


    // --------------------------------------------------------
    // Preferred ChatGPT textarea
    // --------------------------------------------------------

    const textarea =
        document.querySelector(
            "#prompt-textarea"
        );


    if (textarea) {
        return textarea;
    }


    // --------------------------------------------------------
    // Contenteditable
    // --------------------------------------------------------

    const editables =
        document.querySelectorAll(
            'div[contenteditable="true"]'
        );


    if (editables.length > 0) {

        // Prefer visible editor
        for (
            const element of editables
        ) {

            const style =
                window.getComputedStyle(
                    element
                );


            const rect =
                element.getBoundingClientRect();


            if (
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                rect.width > 0 &&
                rect.height > 0
            ) {

                return element;

            }

        }

    }


    return null;

}


// ============================================================
// GET INPUT TEXT
// ============================================================

function readInputText(
    input
) {

    if (!input) {
        return "";
    }


    if (
        input.tagName === "TEXTAREA" ||
        input.tagName === "INPUT"
    ) {

        return (
            input.value || ""
        ).trim();

    }


    return (
        input.innerText ||
        input.textContent ||
        ""
    ).trim();

}


// ============================================================
// GET CURRENT CONVERSATION ID
// ============================================================

function getCurrentConversationId() {

    if (isClaudePlatform()) {

        return getClaudeConversationIdFromHref(
            window.location.pathname
        );

    }


    try {

        const match =
            window.location.pathname.match(
                /\/c\/([^/?#]+)/
            );


        if (match && match[1]) {
            return match[1];
        }

    } catch (error) {

        console.error(
            "[CheelChat] Error getting conversation ID:",
            error
        );

    }


    return "";

}


// ============================================================
// CLEAN CONVERSATION TITLE
// ============================================================

function cleanConversationTitle(title) {

    if (!title) {
        return "";
    }


    return title
        .replace(/\s+/g, " ")
        .trim();

}


// ============================================================
// GET CHATGPT SIDEBAR CONVERSATION TITLE
// ============================================================

function getSidebarConversationTitle() {

    try {

        const conversationId =
            getCurrentConversationId();


        if (!conversationId) {
            return "";
        }


        // ChatGPT exposes conversation items through
        // sidebar links using data-sidebar-item="true".

        const exactSelector =
            `a[data-sidebar-item="true"][href="/c/${conversationId}"]`;


        const exactLink =
            document.querySelector(
                exactSelector
            );


        if (exactLink) {

            const ariaTitle =
                cleanConversationTitle(
                    exactLink.getAttribute("aria-label") || ""
                );


            if (ariaTitle) {

                return ariaTitle
                    .replace(
                        /^Open conversation options for\s+/i,
                        ""
                    )
                    .trim();

            }


            const content =
                exactLink.querySelector(
                    'span[data-marquee-text="true"] ._NCija_content'
                );


            if (content) {

                const title =
                    cleanConversationTitle(
                        content.innerText ||
                        content.textContent ||
                        ""
                    );


                if (title) {
                    return title;
                }

            }

        }


        // Fallback for URL variations

        const links =
            document.querySelectorAll(
                'a[data-sidebar-item="true"][href*="/c/"]'
            );


        for (const link of links) {

            const href =
                link.getAttribute("href") || "";


            const match =
                href.match(
                    /\/c\/([^/?#]+)/
                );


            if (
                !match ||
                match[1] !== conversationId
            ) {
                continue;
            }


            const ariaTitle =
                cleanConversationTitle(
                    link.getAttribute("aria-label") || ""
                );


            if (ariaTitle) {

                return ariaTitle
                    .replace(
                        /^Open conversation options for\s+/i,
                        ""
                    )
                    .trim();

            }


            const content =
                link.querySelector(
                    'span[data-marquee-text="true"] ._NCija_content'
                );


            if (content) {

                const title =
                    cleanConversationTitle(
                        content.innerText ||
                        content.textContent ||
                        ""
                    );


                if (title) {
                    return title;
                }

            }

        }

        // Fallbacks: the link's own text, then the tab title.
        const linkText =
            getSidebarTitle(
                exactLink ||
                document.querySelector(
                    `a[href*="/c/${conversationId}"]`
                )
            );


        if (
            linkText &&
            linkText.toLowerCase() !== "chatgpt"
        ) {
            return linkText;
        }


        const pageTitle =
            cleanConversationTitle(
                document.title || ""
            )
                .replace(
                    /\s*[-–—|]\s*ChatGPT\s*$/i,
                    ""
                )
                .trim();


        if (
            pageTitle &&
            pageTitle.toLowerCase() !== "chatgpt"
        ) {
            return pageTitle;
        }

    } catch (error) {

        console.error(
            "[CheelChat] Sidebar title lookup error:",
            error
        );

    }


    return "";

}


// ============================================================
// GET CHATGPT CONVERSATION TITLE
// ============================================================

function getConversationTitle() {

    // IMPORTANT:
    // The sidebar is the source of truth.
    // We DO NOT use the first user message as a title.

    if (isClaudePlatform()) {

        return getClaudeConversationTitle();

    }


    return getSidebarConversationTitle();

}


// ============================================================
// CURRENT SESSION ID
// ============================================================

function getCurrentSessionId() {

    const conversationId =
        getCurrentConversationId();


    if (!conversationId) {
        return "";
    }


    if (isClaudePlatform()) {

        return (
            CLAUDE_CHAT_PREFIX +
            conversationId
        );

    }


    return new URL(
        `/c/${conversationId}`,
        window.location.origin
    ).href;

}


// ============================================================
// HISTORY SYNC STATE
// ============================================================

let historySyncRunning = false;

let lastHistorySyncSignature = "";


// ============================================================
// EXTRACT CONVERSATION ID FROM HREF
// ============================================================

function getConversationIdFromHref(
    href
) {

    const match =
        String(href || "").match(
            /\/c\/([^/?#]+)/
        );


    return (
        match &&
        match[1]
    ) || "";

}


// ============================================================
// GET SIDEBAR TITLE FROM LINK
// ============================================================

function getSidebarTitle(
    link
) {

    if (!link) {
        return "";
    }


    const aria =
        cleanConversationTitle(
            link.getAttribute("aria-label") || ""
        );


    if (aria) {

        return aria
            .replace(
                /^Open conversation options for\s+/i,
                ""
            )
            .replace(
                /^Pin\s+/i,
                ""
            )
            .trim();

    }


    const marquee =
        link.querySelector(
            'span[data-marquee-text="true"] ._NCija_content'
        );


    if (marquee) {

        return cleanConversationTitle(
            marquee.innerText ||
            marquee.textContent ||
            ""
        );

    }


    const text =
        cleanConversationTitle(
            link.innerText ||
            link.textContent ||
            ""
        );


    return text;

}


// ============================================================
// COLLECT VISIBLE SIDEBAR CONVERSATIONS
// ============================================================

function collectVisibleSidebarConversations() {

    const result =
        new Map();


    const links =
        document.querySelectorAll(
            'a[data-sidebar-item="true"][href*="/c/"]'
        );


    links.forEach(
        (link) => {

            const id =
                getConversationIdFromHref(
                    link.getAttribute("href") || ""
                );


            if (
                !id ||
                id.startsWith("test-")
            ) {
                return;
            }


            const title =
                getSidebarTitle(
                    link
                );


            if (
                !title ||
                title.toLowerCase() === "chatgpt"
            ) {
                return;
            }


            const sessionId =
                new URL(
                    `/c/${id}`,
                    window.location.origin
                ).href;


            result.set(
                id,
                {
                    conversation_id:
                        id,

                    session_id:
                        sessionId,

                    title:
                        title
                }
            );

        }
    );


    return result;

}


// ============================================================
// FIND CHATGPT HISTORY SCROLL CONTAINER
// ============================================================

function findHistoryScrollContainer() {

    const firstLink =
        document.querySelector(
            'a[data-sidebar-item="true"][href*="/c/"]'
        );


    if (!firstLink) {
        return null;
    }


    let node =
        firstLink.parentElement;


    let best =
        null;


    while (
        node &&
        node !== document.body
    ) {

        const style =
            window.getComputedStyle(
                node
            );


        const canScroll =
            node.scrollHeight >
            node.clientHeight + 30 &&
            (
                style.overflowY === "auto" ||
                style.overflowY === "scroll" ||
                style.overflowY === "overlay"
            );


        if (canScroll) {

            best =
                node;

            break;

        }


        node =
            node.parentElement;

    }


    return best;

}


// ============================================================
// SLEEP
// ============================================================

function sleep(
    ms
) {

    return new Promise(
        (resolve) => {

            setTimeout(
                resolve,
                ms
            );

        }
    );

}


// ============================================================
// SEND CONVERSATION TITLES
// ============================================================

function sendConversationTitles(
    conversations
) {

    if (
        !conversations ||
        !conversations.length
    ) {
        return;
    }


    try {

        chrome.runtime.sendMessage(
            {
                type:
                    "conversationTitles",

                conversations:
                    conversations
            },
            () => {

                if (
                    chrome.runtime.lastError
                ) {

                    log(
                        "History sync message error:",
                        chrome.runtime.lastError.message
                    );

                }

            }
        );

    } catch (error) {

        console.error(
            "[CheelChat] History sync error:",
            error
        );

    }

}


// ============================================================
// SYNC ALL CHATGPT HISTORY
// ============================================================

async function syncAllChatGPTHistory() {

    if (isClaudePlatform()) {

        syncClaudeVisibleHistory();

        return;

    }


    if (
        historySyncRunning
    ) {

        log(
            "History sync already running."
        );

        return;

    }


    historySyncRunning =
        true;


    let container =
        null;


    let originalScrollTop =
        0;


    let originalScrollBehavior =
        "";


    try {

        const all =
            new Map();


        container =
            findHistoryScrollContainer();


        // ----------------------------------------------------
        // First collect currently visible conversations
        // ----------------------------------------------------

        for (
            const [id, item]
            of collectVisibleSidebarConversations()
        ) {

            all.set(
                id,
                item
            );

        }


        // ----------------------------------------------------
        // If sidebar is not scrollable, send what we have
        // ----------------------------------------------------

        if (!container) {

            const list =
                Array.from(
                    all.values()
                );


            list.forEach(
                (
                    item,
                    index
                ) => {

                    item.sidebar_order =
                        index;

                }
            );


            sendConversationTitles(
                list
            );


            log(
                `ChatGPT history synced: ${list.length} conversations.`
            );


            return;

        }


        // ----------------------------------------------------
        // Save sidebar position
        // ----------------------------------------------------

        originalScrollTop =
            container.scrollTop;


        originalScrollBehavior =
            container.style.scrollBehavior;


        // ----------------------------------------------------
        // Temporarily disable smooth scrolling
        // ----------------------------------------------------

        container.style.scrollBehavior =
            "auto";


        // ----------------------------------------------------
        // Start from top
        //
        // IMPORTANT:
        // This function is ONLY called manually from popup.
        // It is NOT called every few seconds anymore.
        // ----------------------------------------------------

        container.scrollTop =
            0;


        await sleep(
            120
        );


        let stableBottomPasses =
            0;


        let lastCount =
            all.size;


        let lastScrollTop =
            -1;


        // ----------------------------------------------------
        // Scan virtualized/lazy-loaded sidebar
        // ----------------------------------------------------

        for (
            let pass = 0;
            pass < 12000;
            pass++
        ) {

            // Collect currently rendered items

            for (
                const [id, item]
                of collectVisibleSidebarConversations()
            ) {

                all.set(
                    id,
                    item
                );

            }


            const maxScroll =
                Math.max(
                    0,
                    container.scrollHeight -
                    container.clientHeight
                );


            const atBottom =
                container.scrollTop >=
                maxScroll - 4;


            if (atBottom) {

                if (
                    all.size ===
                    lastCount
                ) {

                    stableBottomPasses++;

                } else {

                    stableBottomPasses =
                        0;

                }


                lastCount =
                    all.size;


                if (
                    stableBottomPasses >= 6
                ) {

                    break;

                }

            } else {

                stableBottomPasses =
                    0;

            }


            const step =
                Math.max(
                    300,
                    Math.floor(
                        container.clientHeight *
                        0.85
                    )
                );


            const nextTop =
                Math.min(
                    maxScroll,
                    container.scrollTop +
                    step
                );


            if (
                nextTop ===
                lastScrollTop &&
                atBottom
            ) {

                break;

            }


            lastScrollTop =
                container.scrollTop;


            container.scrollTop =
                nextTop;


            await sleep(
                55
            );

        }


        // ----------------------------------------------------
        // Restore the user's original sidebar position
        // ----------------------------------------------------

        container.scrollTop =
            originalScrollTop;


        container.style.scrollBehavior =
            originalScrollBehavior;


        // ----------------------------------------------------
        // Convert map to array
        // ----------------------------------------------------

        const list =
            Array.from(
                all.values()
            );


        // ----------------------------------------------------
        // PRESERVE CHATGPT SIDEBAR ORDER
        //
        // index 0 = newest/recently active
        // index 1 = next
        // index 2 = next...
        // ----------------------------------------------------

        list.forEach(
            (
                item,
                index
            ) => {

                item.sidebar_order =
                    index;

            }
        );


        // ----------------------------------------------------
        // Signature includes order
        // ----------------------------------------------------

        const signature =
            list
                .map(
                    (item) =>
                        `${item.sidebar_order ?? ""}|${item.conversation_id}|${item.title}`
                )
                .join("\n");


        // ----------------------------------------------------
        // Only send when something changed
        // ----------------------------------------------------

        if (
            signature !==
            lastHistorySyncSignature
        ) {

            lastHistorySyncSignature =
                signature;


            sendConversationTitles(
                list
            );


            log(
                `ChatGPT history synced: ${list.length} conversations.`
            );

        } else {

            log(
                `ChatGPT history unchanged: ${list.length} conversations.`
            );

        }

    } catch (error) {

        console.error(
            "[CheelChat] Could not sync complete ChatGPT history:",
            error
        );

    } finally {

        // ----------------------------------------------------
        // Always restore sidebar position
        // ----------------------------------------------------

        if (container) {

            try {

                container.scrollTop =
                    originalScrollTop;


                container.style.scrollBehavior =
                    originalScrollBehavior;

            } catch (restoreError) {

                console.error(
                    "[CheelChat] Could not restore sidebar position:",
                    restoreError
                );

            }

        }


        historySyncRunning =
            false;

    }

}


// ============================================================
// SEND CURRENT CONVERSATION TITLE
// ============================================================

async function sendCurrentConversationTitleIfEnabled() {

    if (
        await isExtensionEnabled()
    ) {

        sendCurrentConversationTitle();

    }

}


function sendCurrentConversationTitle() {

    const conversationId =
        getCurrentConversationId();


    const sessionId =
        getCurrentSessionId();


    if (
        !conversationId ||
        !sessionId
    ) {

        return false;

    }


    const title =
        getConversationTitle();


    if (!title) {

        return false;

    }


    try {

        chrome.runtime.sendMessage(
            {
                type:
                    "conversationTitle",

                session_id:
                    sessionId,

                title:
                    title,

                platform:
                    PLATFORM
            },
            () => {

                if (
                    chrome.runtime.lastError
                ) {
                    return;
                }

            }
        );


        return true;

    } catch (error) {

        console.error(
            "[CheelChat] Could not send conversation title:",
            error
        );


        return false;

    }

}


// ============================================================
// RETRY TITLE
// ============================================================

function updateConversationTitleWithRetry(
    attempts = 12
) {

    let count =
        0;


    const tryUpdate =
        () => {

            count++;


            const success =
                sendCurrentConversationTitle();


            if (success) {
                return;
            }


            if (
                count >= attempts
            ) {
                return;
            }


            setTimeout(
                tryUpdate,
                500
            );

        };


    tryUpdate();

}


// ============================================================
// SET INPUT TEXT
// ============================================================

function setInputText(
    input,
    text
) {

    if (!input) {
        return false;
    }


    input.focus();


    // --------------------------------------------------------
    // TEXTAREA
    // --------------------------------------------------------

    if (
        input.tagName ===
        "TEXTAREA"
    ) {

        const setter =
            Object.getOwnPropertyDescriptor(
                HTMLTextAreaElement.prototype,
                "value"
            )?.set;


        if (setter) {

            setter.call(
                input,
                text
            );

        } else {

            input.value =
                text;

        }


        input.dispatchEvent(
            new Event(
                "input",
                {
                    bubbles:
                        true
                }
            )
        );


        input.dispatchEvent(
            new Event(
                "change",
                {
                    bubbles:
                        true
                }
            )
        );


        return inputContainsText(
            input,
            text
        );

    }


    // --------------------------------------------------------
    // CONTENTEDITABLE
    // --------------------------------------------------------

    if (
        input.isContentEditable
    ) {

        const selection =
            window.getSelection();


        const range =
            document.createRange();


        range.selectNodeContents(
            input
        );


        selection.removeAllRanges();


        selection.addRange(
            range
        );


        let inserted =
            false;


        try {

            inserted =
                document.execCommand(
                    "insertText",
                    false,
                    text
                );

        } catch (error) {

            inserted =
                false;

        }


        if (!inserted) {

            input.textContent =
                text;

        }


        input.dispatchEvent(
            new InputEvent(
                "input",
                {
                    bubbles:
                        true,

                    inputType:
                        "insertText",

                    data:
                        text
                }
            )
        );


        input.dispatchEvent(
            new Event(
                "change",
                {
                    bubbles:
                        true
                }
            )
        );


        return inputContainsText(
            input,
            text
        );

    }


    return false;

}


// ============================================================
// VERIFY INJECTED TEXT
//
// Success is reported only when the input box really holds
// the start of the inserted text.
// ============================================================

function inputContainsText(
    input,
    text
) {

    const normalize =
        (value) =>
            String(value || "")
                .replace(/\s+/g, " ")
                .trim();


    const probe =
        normalize(text)
            .slice(0, 40);


    if (!probe) {
        return true;
    }


    const found =
        normalize(
            readInputText(input)
        ).includes(probe);


    if (!found) {

        log(
            "Injected text could not be verified in the input box."
        );

    }


    return found;

}


// ============================================================
// GET CURRENT PROMPT
// ============================================================

function getCurrentPrompt() {

    const input =
        findChatInput();


    if (!input) {

        log(
            "ChatGPT input not found."
        );


        return "";

    }


    return readInputText(
        input
    );

}


// ============================================================
// MESSAGE HANDLERS
// ============================================================

chrome.runtime.onMessage.addListener(
    (
        request,
        sender,
        sendResponse
    ) => {

        // ----------------------------------------------------
        // GET PROMPT
        // ----------------------------------------------------

        if (
            request.type ===
            "getPrompt"
        ) {

            try {

                const prompt =
                    getCurrentPrompt();


                sendResponse(
                    {
                        prompt:
                            prompt
                    }
                );

            } catch (error) {

                console.error(
                    "[CheelChat] getPrompt error:",
                    error
                );


                sendResponse(
                    {
                        prompt:
                            ""
                    }
                );

            }


            return true;

        }


        // ----------------------------------------------------
        // MANUAL HISTORY SYNC
        //
        // This is the ONLY way the popup asks content.js
        // to scan the complete ChatGPT sidebar.
        // ----------------------------------------------------

        if (
            request.type ===
            "syncHistory"
        ) {

            isExtensionEnabled()
                .then(
                    (enabled) => {

                        if (!enabled) {

                            log(
                                "Capture is OFF: sidebar sync skipped."
                            );

                            return "disabled";

                        }


                        return syncAllChatGPTHistory();

                    }
                )
                .then(
                    () => {

                        sendResponse(
                            {
                                success:
                                    true
                            }
                        );

                    }
                )
                .catch(
                    (error) => {

                        console.error(
                            "[CheelChat] Manual history sync failed:",
                            error
                        );


                        sendResponse(
                            {
                                success:
                                    false
                            }
                        );

                    }
                );


            return true;

        }


        // ----------------------------------------------------
        // INJECT CONTEXT
        // ----------------------------------------------------

        if (
            request.type ===
            "injectContext"
        ) {

            try {

                const input =
                    findChatInput();


                if (!input) {

                    console.warn(
                        "[CheelChat] ChatGPT input field not found."
                    );


                    sendResponse(
                        {
                            success:
                                false
                        }
                    );


                    return true;

                }


                const success =
                    setInputText(
                        input,
                        request.text ||
                        ""
                    );


                if (success) {

                    input.focus();


                    log(
                        "Context successfully injected."
                    );


                    sendResponse(
                        {
                            success:
                                true
                        }
                    );

                } else {

                    sendResponse(
                        {
                            success:
                                false
                        }
                    );

                }

            } catch (error) {

                console.error(
                    "[CheelChat] Injection error:",
                    error
                );


                sendResponse(
                    {
                        success:
                            false
                    }
                );

            }


            return true;

        }

    }
);


// ============================================================
// STABLE MESSAGE KEY
// ============================================================

function getStableMessageKey(
    element,
    role,
    index,
    content
) {

    const domId =
        element.getAttribute(
            "data-message-id"
        );


    if (domId) {

        return (
            `${role}:${domId}`
        );

    }


    return (
        `${role}:${index}:${content}`
    );

}


// ============================================================
// CHATGPT REPLY STABILITY
// ============================================================

const CHATGPT_STABLE_MS =
    2000;

// key -> { text, since } for replies that may still be streaming
const chatgptPendingReplies =
    new Map();

// key -> text last sent to the backend
const chatgptSentReplies =
    new Map();

let chatgptRecheckTimer =
    null;


function resetChatGPTCaptureState() {

    chatgptPendingReplies.clear();

    chatgptSentReplies.clear();


    if (chatgptRecheckTimer) {

        clearTimeout(
            chatgptRecheckTimer
        );

        chatgptRecheckTimer =
            null;

    }

}


function scheduleChatGPTRecheck() {

    if (chatgptRecheckTimer) {
        return;
    }


    chatgptRecheckTimer =
        setTimeout(
            () => {

                chatgptRecheckTimer =
                    null;

                captureAllMessages();

            },
            CHATGPT_STABLE_MS + 150
        );

}


// "user:<data-message-id>" / "assistant:<data-message-id>",
// or "" when the page gives no id (the backend then falls back
// to its own content-based key).
function getChatGPTMessageKey(
    element,
    role
) {

    const domId =
        element.getAttribute(
            "data-message-id"
        );


    return domId
        ? `${role}:${domId}`
        : "";

}


// ============================================================
// CHATGPT MESSAGE ELEMENTS
//
// The first selector is the older ChatGPT layout (with
// data-message-author-role and data-message-id). The others
// are the current layout, where turns have no message id.
// The first selector that matches anything is used.
// ============================================================

const CHATGPT_MESSAGE_SELECTORS = {

    user: [
        'div[data-message-author-role="user"]',
        'div[data-user-message-bubble="true"]'
    ],

    assistant: [
        'div[data-message-author-role="assistant"]',
        'div[data-markdown-text-style="assistant-message"]',
        'div[data-chatgpt-assistant-response]',
        'div[data-turn-response="answer"]'
    ]

};


function findChatGPTMessages(
    role
) {

    const selectors =
        CHATGPT_MESSAGE_SELECTORS[role] ||
        [];


    for (const selector of selectors) {

        try {

            const found =
                document.querySelectorAll(
                    selector
                );


            if (found.length) {
                return Array.from(found);
            }

        } catch (error) {

            log(
                "Selector failed:",
                selector,
                error
            );

        }

    }


    return [];

}


function readChatGPTText(
    element
) {

    return (
        element.innerText ||
        element.textContent ||
        ""
    )
        .trim()
        .replace(
            /^(You said|ChatGPT said):?\s*/i,
            ""
        )
        .trim();

}


// Key for a reply when the page gives no message id: the
// question it answers (the nearest user message before it).
// A regenerated reply keeps the same key, so the backend
// replaces the old text instead of adding a copy.
function getChatGPTReplyKey(
    element
) {

    const bubbles =
        document.querySelectorAll(
            'div[data-user-message-bubble="true"], div[data-message-author-role="user"]'
        );


    let question =
        null;


    bubbles.forEach(
        (bubble) => {

            if (
                bubble.compareDocumentPosition(
                    element
                ) &
                Node.DOCUMENT_POSITION_FOLLOWING
            ) {

                question =
                    bubble;

            }

        }
    );


    if (!question) {
        return "";
    }


    const text =
        readChatGPTText(
            question
        );


    return text
        ? `assistant:after:${hashText(text)}`
        : "";

}


// ============================================================
// CAPTURE CHAT MESSAGES
// ============================================================

async function captureAllMessages() {

    try {

        const enabled =
            await isExtensionEnabled();


        if (!enabled) {

            log(
                "Extension is OFF."
            );


            return;

        }


        const sessionId =
            getCurrentSessionId();


        if (!sessionId) {

            log(
                "Not inside a ChatGPT conversation."
            );


            return;

        }


        // ----------------------------------------------------
        // Save current real sidebar title
        // ----------------------------------------------------

        sendCurrentConversationTitle();


        if (isClaudePlatform()) {

            captureClaudeMessages(
                sessionId
            );

            return;

        }


        // ----------------------------------------------------
        // Find user messages
        // ----------------------------------------------------

        const userElements =
            findChatGPTMessages(
                "user"
            );


        // ----------------------------------------------------
        // Find assistant messages
        // ----------------------------------------------------

        const assistantElements =
            findChatGPTMessages(
                "assistant"
            );


        log(
            `Found ${userElements.length} user and ${assistantElements.length} assistant messages.`
        );


        let newMessagesFound =
            0;


        // ====================================================
        // USER MESSAGES
        // ====================================================

        userElements.forEach(
            (
                element,
                index
            ) => {

                const content =
                    readChatGPTText(
                        element
                    );


                if (!content) {
                    return;
                }


                // Without a message id (current layout) the
                // text itself identifies the message; the list
                // index moves as ChatGPT renders turns in and
                // out while scrolling.
                const id =
                    getChatGPTMessageKey(
                        element,
                        "user"
                    ) ||
                    `user:${hashText(content)}`;


                if (
                    processedMessages.has(id)
                ) {
                    return;
                }


                processedMessages.add(
                    id
                );


                newMessagesFound++;


                sendToBackground(
                    {
                        session_id:
                            sessionId,

                        title:
                            getConversationTitle(),

                        role:
                            "user",

                        content:
                            content,

                        message_key:
                            getChatGPTMessageKey(
                                element,
                                "user"
                            )
                    }
                );

            }
        );


        // ====================================================
        // ASSISTANT MESSAGES
        //
        // Replies stream in. A reply is sent only after its
        // text has stayed the same for CHATGPT_STABLE_MS. If a
        // reply that was already sent changes again (for
        // example it is regenerated), it is re-sent with the
        // same message_key and the backend replaces the text.
        // ====================================================

        const now =
            Date.now();


        let waiting =
            false;


        assistantElements.forEach(
            (
                element,
                index
            ) => {

                const content =
                    readChatGPTText(
                        element
                    );


                if (!content) {
                    return;
                }


                const key =
                    getChatGPTMessageKey(
                        element,
                        "assistant"
                    ) ||
                    getChatGPTReplyKey(
                        element
                    );


                // The question this reply answers is not on
                // screen yet; capture it on a later pass.
                if (!key) {
                    return;
                }


                const pending =
                    chatgptPendingReplies.get(
                        key
                    );


                if (
                    !pending ||
                    pending.text !== content
                ) {

                    chatgptPendingReplies.set(
                        key,
                        {
                            text:
                                content,

                            since:
                                now
                        }
                    );


                    waiting =
                        true;


                    return;

                }


                if (
                    now - pending.since <
                    CHATGPT_STABLE_MS
                ) {

                    waiting =
                        true;


                    return;

                }


                if (
                    chatgptSentReplies.get(key) ===
                    content
                ) {
                    return;
                }


                chatgptSentReplies.set(
                    key,
                    content
                );


                newMessagesFound++;


                sendToBackground(
                    {
                        session_id:
                            sessionId,

                        title:
                            getConversationTitle(),

                        role:
                            "assistant",

                        content:
                            content,

                        message_key:
                            key
                    }
                );

            }
        );


        if (waiting) {

            scheduleChatGPTRecheck();

        }


        if (
            newMessagesFound >
            0
        ) {

            log(
                `Captured ${newMessagesFound} new message(s).`
            );

        }

    } catch (error) {

        console.error(
            "[CheelChat] Capture error:",
            error
        );

    }

}


// ============================================================
// MUTATION OBSERVER
// ============================================================

function setupObserver() {

    if (
        isObserverActive
    ) {

        return;

    }


    isObserverActive =
        true;


    const chatContainer =
        document.querySelector(
            "main"
        ) ||
        document.querySelector(
            'div[role="main"]'
        ) ||
        document.body;


    log(
        "Watching ChatGPT for messages..."
    );


    let timeoutId =
        null;


    const observer =
        new MutationObserver(
            (
                mutations
            ) => {

                let hasNewNodes =
                    false;


                for (
                    const mutation
                    of mutations
                ) {

                    if (
                        mutation.addedNodes &&
                        mutation.addedNodes.length >
                        0
                    ) {

                        hasNewNodes =
                            true;

                        break;

                    }

                }


                if (
                    !hasNewNodes
                ) {

                    return;

                }


                if (timeoutId) {

                    clearTimeout(
                        timeoutId
                    );

                }


                timeoutId =
                    setTimeout(
                        () => {

                            captureAllMessages();


                            timeoutId =
                                null;

                        },
                        400
                    );

            }
        );


    observer.observe(
        chatContainer,
        {
            childList:
                true,

            subtree:
                true,

            characterData:
                false,

            attributes:
                false
        }
    );


    // --------------------------------------------------------
    // Send current title (only while capture is ON).
    //
    // IMPORTANT:
    // We intentionally DO NOT call
    // syncAllChatGPTHistory() here.
    // --------------------------------------------------------

    sendCurrentConversationTitleIfEnabled();


    // --------------------------------------------------------
    // Initial message capture
    // --------------------------------------------------------

    setTimeout(
        captureAllMessages,
        1500
    );

}


// ============================================================
// STORAGE CHANGES
// ============================================================

try {

    chrome.storage.onChanged.addListener(
        (
            changes,
            namespace
        ) => {

            if (
                namespace ===
                "local" &&
                changes.enabled
            ) {

                const enabled =
                    changes.enabled.newValue;


                if (enabled) {

                    captureAllMessages();

                }

            }

        }
    );

} catch (error) {

    console.error(
        "[CheelChat] Storage listener error:",
        error
    );

}


// ============================================================
// PAGE READY
// ============================================================

if (
    document.readyState ===
    "complete"
) {

    setTimeout(
        setupObserver,
        700
    );

} else {

    window.addEventListener(
        "load",
        () => {

            setTimeout(
                setupObserver,
                700
            );

        }
    );

}


// ============================================================
// URL CHANGE DETECTION
// ============================================================

let lastUrl =
    window.location.href;


setInterval(
    () => {

        const currentUrl =
            window.location.href;


        if (
            currentUrl !==
            lastUrl
        ) {

            lastUrl =
                currentUrl;


            // Clear old conversation message IDs
            processedMessages.clear();

            resetClaudeCaptureState();

            resetChatGPTCaptureState();


            log(
                "New ChatGPT conversation detected."
            );


            // Send title for the new conversation
            // (only while capture is ON).
            sendCurrentConversationTitleIfEnabled();


            // IMPORTANT:
            // Do NOT scan the complete sidebar here.
            //
            // The previous implementation did:
            //
            // syncAllChatGPTHistory();
            //
            // which caused the ChatGPT sidebar to move.
            //
            // Now we only capture the new conversation.

            setTimeout(
                captureAllMessages,
                1800
            );

        }

    },
    1200
);


// ============================================================
// IMPORTANT
// ============================================================
//
// There is NO periodic history scanner here.
//
// DO NOT add something like:
//
// setInterval(() => {
//     syncAllChatGPTHistory();
// }, 10000);
//
// The sidebar history scan is triggered ONLY by:
//
// request.type === "syncHistory"
//
// from popup.js.
//
// ============================================================

log(
    "CheelChat content script ready."
);
