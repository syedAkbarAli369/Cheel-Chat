// ============================================================
// CHEELCHAT BACKGROUND SERVICE WORKER
// ============================================================

const BACKEND_URL =
    "http://127.0.0.1:8000/ingest";

const TITLES_URL =
    "http://127.0.0.1:8000/sync-titles";


// Requests that failed (backend not running) wait here and are
// retried later, so captured messages are never lost.
const OUTBOX_KEY =
    "backend_outbox";

const OUTBOX_LIMIT =
    1000;

const RETRY_ALARM =
    "cheelchat-retry-outbox";


// ============================================================
// STORAGE WRITE QUEUE
//
// chrome.storage.local has no transactions: two captures that
// read-modify-write at the same time would overwrite each
// other. Every write goes through this queue so they run one
// after another.
// ============================================================

let storageQueue =
    Promise.resolve();


function withStorageLock(
    task
) {

    const run =
        storageQueue.then(
            task,
            task
        );


    storageQueue =
        run.catch(
            (error) => {

                console.error(
                    "[CheelChat] Storage task failed:",
                    error
                );
            }
        );


    return run;
}


function storageGet(
    keys
) {

    return new Promise(
        (resolve) => {

            chrome.storage.local.get(
                keys,
                (result) =>
                    resolve(result || {})
            );
        }
    );
}


function storageSet(
    values
) {

    return new Promise(
        (resolve) => {

            chrome.storage.local.set(
                values,
                () => resolve()
            );
        }
    );
}


// ============================================================
// MESSAGE LISTENER
// ============================================================

chrome.runtime.onMessage.addListener(
    (
        message,
        sender,
        sendResponse
    ) => {

        // ====================================================
        // NEW CHAT MESSAGE
        // ====================================================

        if (
            message.type ===
            "newMessage"
        ) {

            const payload =
                message.payload || {};


            saveToLocalStorage(
                payload
            );


            syncToBackend(
                payload
            ).then(
                (synced) => {

                    sendResponse(
                        {
                            status:
                                synced
                                    ? "saved_and_synced"
                                    : "saved_and_queued"
                        }
                    );
                }
            );


            return true;
        }


        // ====================================================
        // ONE CONVERSATION TITLE
        // ====================================================

        if (
            message.type ===
            "conversationTitle"
        ) {

            const payload = {

                session_id:
                    message.session_id ||
                    "",

                title:
                    message.title ||
                    "",

                last_seen:
                    new Date().toISOString(),

                platform:
                    message.platform ||
                    ""
            };


            saveConversationTitleLocally(
                payload.session_id,
                payload.title
            );


            syncTitlesToBackend(
                [
                    payload
                ]
            ).then(
                (synced) => {

                    sendResponse(
                        {
                            status:
                                synced
                                    ? "title_saved"
                                    : "title_queued"
                        }
                    );
                }
            );


            return true;
        }


        // ====================================================
        // MULTIPLE CONVERSATION TITLES
        // ====================================================

        if (
            message.type ===
            "conversationTitles"
        ) {

            const conversations =
                Array.isArray(
                    message.conversations
                )
                    ? message.conversations
                    : [];


            if (
                !conversations.length
            ) {

                sendResponse(
                    {
                        status:
                            "no_titles",
                        count:
                            0
                    }
                );

                return false;
            }


            saveConversationTitlesLocally(
                conversations
            );


            syncTitlesToBackend(
                conversations
            ).then(
                (synced) => {

                    sendResponse(
                        {
                            status:
                                synced
                                    ? "titles_saved"
                                    : "titles_queued",
                            count:
                                conversations.length
                        }
                    );
                }
            );


            return true;
        }


        return false;
    }
);


// ============================================================
// SAVE MESSAGE LOCALLY
// ============================================================

function saveToLocalStorage(
    payload
) {

    if (
        !payload.session_id ||
        !payload.role ||
        !payload.content
    ) {
        return Promise.resolve();
    }


    return withStorageLock(
        async () => {

            const result =
                await storageGet(
                    [
                        "chat_sessions",
                        "chat_session_titles"
                    ]
                );


            const sessions =
                result.chat_sessions ||
                {};

            const titles =
                result.chat_session_titles ||
                {};


            const sessionId =
                payload.session_id;


            if (
                !sessions[sessionId]
            ) {

                sessions[sessionId] =
                    [];
            }


            // ------------------------------------------------
            // Save REAL title only.
            // ------------------------------------------------

            if (
                payload.title &&
                payload.title.trim()
            ) {

                titles[sessionId] =
                    payload.title.trim();
            }


            // ------------------------------------------------
            // Stable message key. A repeated key with new text
            // replaces the old text (a reply that finished
            // streaming after it was first captured).
            // ------------------------------------------------

            const messageKey =
                payload.message_key ||
                `${payload.role}|${payload.content}`;


            const existing =
                sessions[
                    sessionId
                ].find(
                    (item) =>
                        item &&
                        item.message_key ===
                            messageKey
                );


            if (existing) {

                existing.content =
                    payload.content;

            } else {

                sessions[
                    sessionId
                ].push(
                    {
                        role:
                            payload.role,

                        content:
                            payload.content,

                        message_key:
                            messageKey,

                        timestamp:
                            new Date().toISOString()
                    }
                );
            }


            await storageSet(
                {
                    chat_sessions:
                        sessions,

                    chat_session_titles:
                        titles,

                    current_message_count:
                        sessions[
                            sessionId
                        ].length
                }
            );
        }
    );
}


// ============================================================
// SAVE ONE TITLE LOCALLY
// ============================================================

function saveConversationTitleLocally(
    sessionId,
    title
) {

    if (
        !sessionId ||
        !title ||
        !title.trim()
    ) {
        return Promise.resolve();
    }


    return withStorageLock(
        async () => {

            const result =
                await storageGet(
                    [
                        "chat_session_titles"
                    ]
                );


            const titles =
                result.chat_session_titles ||
                {};


            titles[
                sessionId
            ] =
                title.trim();


            await storageSet(
                {
                    chat_session_titles:
                        titles
                }
            );
        }
    );
}


// ============================================================
// SAVE MANY TITLES LOCALLY
// ============================================================

function saveConversationTitlesLocally(
    conversations
) {

    return withStorageLock(
        async () => {

            const result =
                await storageGet(
                    [
                        "chat_session_titles"
                    ]
                );


            const titles =
                result.chat_session_titles ||
                {};


            conversations.forEach(
                (item) => {

                    if (
                        item.session_id &&
                        item.title &&
                        item.title.trim()
                    ) {

                        titles[
                            item.session_id
                        ] =
                            item.title.trim();
                    }
                }
            );


            await storageSet(
                {
                    chat_session_titles:
                        titles
                }
            );
        }
    );
}


// ============================================================
// POST WITH OUTBOX
//
// Resolves true only after the backend answered 2xx. On any
// failure the request is queued and false is returned.
// ============================================================

async function postJson(
    url,
    body
) {

    const response =
        await fetch(
            url,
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
                        body
                    )
            }
        );


    if (
        !response.ok
    ) {

        throw new Error(
            `Backend returned ${response.status}`
        );
    }


    return response.json();
}


// Every request joins the back of the outbox, then the outbox
// is delivered from the front. This keeps the backend
// receiving messages in the order they were captured, even
// after it was down for a while.
function postOrQueue(
    url,
    body,
    label
) {

    const item = {

        id:
            `${Date.now()}-${Math.random().toString(36).slice(2)}`,

        url:
            url,

        body:
            body,

        label:
            label,

        queued_at:
            new Date().toISOString()
    };


    return addToOutbox(
        item
    )
        .then(
            () => flushOutbox()
        )
        .then(
            (outboxEmpty) => {

                if (!outboxEmpty) {

                    console.warn(
                        `[CheelChat] ${label} queued; backend not reachable, will retry.`
                    );
                }

                return outboxEmpty;
            }
        );
}


function syncToBackend(
    payload
) {

    return postOrQueue(
        BACKEND_URL,
        {
            session_id:
                payload.session_id,

            role:
                payload.role,

            content:
                payload.content,

            title:
                payload.title ||
                "",

            message_key:
                payload.message_key ||
                "",

            platform:
                payload.platform ||
                ""
        },
        "Message"
    );
}


function syncTitlesToBackend(
    conversations
) {

    if (
        !conversations ||
        !conversations.length
    ) {
        return Promise.resolve(true);
    }


    return postOrQueue(
        TITLES_URL,
        {
            conversations:
                conversations
        },
        "Titles"
    );
}


// ============================================================
// OUTBOX
// ============================================================

function addToOutbox(
    item
) {

    return withStorageLock(
        async () => {

            const result =
                await storageGet(
                    [
                        OUTBOX_KEY
                    ]
                );


            const outbox =
                Array.isArray(
                    result[OUTBOX_KEY]
                )
                    ? result[OUTBOX_KEY]
                    : [];


            outbox.push(
                item
            );


            // Keep the newest items if the backend stays down
            // for a very long time.
            while (
                outbox.length >
                OUTBOX_LIMIT
            ) {
                outbox.shift();
            }


            await storageSet(
                {
                    [OUTBOX_KEY]:
                        outbox
                }
            );
        }
    );
}


// One delivery run at a time; callers that arrive while a run
// is active wait for a fresh run, so their own item is sent.
let flushChain =
    Promise.resolve(true);


function flushOutbox() {

    flushChain =
        flushChain
            .catch(() => false)
            .then(deliverOutbox);


    return flushChain;
}


// Sends queued items oldest first and removes each one only
// after the backend accepted it. Resolves true when the
// outbox is empty afterwards.
async function deliverOutbox() {

    let sent =
        0;


    try {

        while (true) {

            const result =
                await storageGet(
                    [
                        OUTBOX_KEY
                    ]
                );


            const items =
                Array.isArray(
                    result[OUTBOX_KEY]
                )
                    ? result[OUTBOX_KEY]
                    : [];


            if (!items.length) {

                if (sent > 0) {

                    console.log(
                        `[CheelChat] Delivered ${sent} request(s).`
                    );
                }

                return true;
            }


            const item =
                items[0];


            try {

                await postJson(
                    item.url,
                    item.body
                );

            } catch (error) {

                console.warn(
                    `[CheelChat] Backend not reachable; ${items.length} request(s) waiting:`,
                    error.message || error
                );

                return false;
            }


            sent++;


            await withStorageLock(
                async () => {

                    const latest =
                        await storageGet(
                            [
                                OUTBOX_KEY
                            ]
                        );


                    const queue =
                        Array.isArray(
                            latest[OUTBOX_KEY]
                        )
                            ? latest[OUTBOX_KEY]
                            : [];


                    // Remove the item just delivered (it is
                    // still the first one: only this chain
                    // removes items, new ones go to the end).
                    if (
                        queue.length &&
                        queue[0].id === item.id
                    ) {
                        queue.shift();
                    }


                    await storageSet(
                        {
                            [OUTBOX_KEY]:
                                queue
                        }
                    );
                }
            );
        }

    } catch (error) {

        console.error(
            "[CheelChat] Outbox delivery error:",
            error
        );


        return false;
    }
}


// ============================================================
// RETRY SCHEDULE
//
// Retry when the service worker starts, and once a minute via
// an alarm (timers do not survive the worker going to sleep).
// ============================================================

function ensureRetryAlarm() {

    try {

        chrome.alarms.create(
            RETRY_ALARM,
            {
                periodInMinutes:
                    1
            }
        );

    } catch (error) {

        console.error(
            "[CheelChat] Could not schedule retries:",
            error
        );
    }
}


chrome.alarms.onAlarm.addListener(
    (alarm) => {

        if (
            alarm &&
            alarm.name === RETRY_ALARM
        ) {
            flushOutbox();
        }
    }
);


chrome.runtime.onStartup.addListener(
    () => {

        ensureRetryAlarm();

        flushOutbox();
    }
);


chrome.runtime.onInstalled.addListener(
    () => {

        ensureRetryAlarm();

        flushOutbox();
    }
);


// Also runs each time the worker wakes up.
ensureRetryAlarm();

flushOutbox();
