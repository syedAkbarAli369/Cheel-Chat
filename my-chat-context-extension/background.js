// ============================================================
// CHEELCHAT BACKGROUND SERVICE WORKER
// ============================================================

const BACKEND_URL =
    "http://127.0.0.1:8000/ingest";

const TITLES_URL =
    "http://127.0.0.1:8000/sync-titles";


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
            );


            sendResponse(
                {
                    status:
                        "saved_and_synced"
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
            );


            sendResponse(
                {
                    status:
                        "title_saved"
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

                return true;
            }


            saveConversationTitlesLocally(
                conversations
            );


            syncTitlesToBackend(
                conversations
            );


            sendResponse(
                {
                    status:
                        "titles_saved",
                    count:
                        conversations.length
                }
            );


            return true;
        }


        return true;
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
        return;
    }


    chrome.storage.local.get(
        [
            "chat_sessions",
            "chat_session_titles"
        ],
        (result) => {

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
            // Stable message key.
            // ------------------------------------------------

            const messageKey =
                payload.message_key ||
                `${payload.role}|${payload.content}`;


            const exists =
                sessions[
                    sessionId
                ].some(
                    (message) =>
                        message &&
                        message.message_key ===
                            messageKey
                );


            if (!exists) {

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


            chrome.storage.local.set(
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
        return;
    }


    chrome.storage.local.get(
        [
            "chat_session_titles"
        ],
        (result) => {

            const titles =
                result.chat_session_titles ||
                {};


            titles[
                sessionId
            ] =
                title.trim();


            chrome.storage.local.set(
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

    chrome.storage.local.get(
        [
            "chat_session_titles"
        ],
        (result) => {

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


            chrome.storage.local.set(
                {
                    chat_session_titles:
                        titles
                }
            );
        }
    );
}


// ============================================================
// SYNC MESSAGE TO BACKEND
// ============================================================

function syncToBackend(
    payload
) {

    fetch(
        BACKEND_URL,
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
                    }
                )
        }
    )
        .then(
            (response) => {

                if (
                    !response.ok
                ) {

                    throw new Error(
                        `Backend returned ${response.status}`
                    );
                }

                return response.json();
            }
        )
        .then(
            (data) => {

                console.log(
                    "[CheelChat] Message synced:",
                    data
                );
            }
        )
        .catch(
            (error) => {

                console.error(
                    "[CheelChat] Message sync failed:",
                    error
                );
            }
        );
}


// ============================================================
// SYNC TITLES TO BACKEND
// ============================================================

function syncTitlesToBackend(
    conversations
) {

    if (
        !conversations ||
        !conversations.length
    ) {
        return;
    }


    fetch(
        TITLES_URL,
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
                        conversations:
                            conversations
                    }
                )
        }
    )
        .then(
            (response) => {

                if (
                    !response.ok
                ) {

                    throw new Error(
                        `Backend returned ${response.status}`
                    );
                }

                return response.json();
            }
        )
        .then(
            (data) => {

                console.log(
                    "[CheelChat] Titles synced:",
                    data
                );
            }
        )
        .catch(
            (error) => {

                console.error(
                    "[CheelChat] Title sync failed:",
                    error
                );
            }
        );
}