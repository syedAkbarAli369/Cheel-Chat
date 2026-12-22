from datetime import datetime
import hashlib
import json
import os

import chromadb
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pydantic import BaseModel, Field
from sentence_transformers import SentenceTransformer


app = FastAPI(
    title="CheelChat API",
    version="0.7.1"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatPayload(BaseModel):
    session_id: str
    role: str = ""
    content: str = ""
    title: str = ""
    message_key: str = ""
    platform: str = ""


class ConversationTitle(BaseModel):
    session_id: str
    title: str
    last_seen: str = ""
    platform: str = ""


class ConversationTitleBatch(BaseModel):
    conversations: list[ConversationTitle] = Field(
        default_factory=list
    )


class RetrieveRequest(BaseModel):
    session_id: str
    query: str
    n_results: int = 3


BASE_DIR = os.path.dirname(
    os.path.abspath(__file__)
)

STORAGE_FILE = os.path.join(
    BASE_DIR,
    "chat_storage.json"
)

CHROMA_PATH = os.path.join(
    BASE_DIR,
    "chroma_db"
)


def load_storage():

    if not os.path.exists(
        STORAGE_FILE
    ):
        return {}

    try:

        with open(
            STORAGE_FILE,
            "r",
            encoding="utf-8"
        ) as file:

            data = json.load(file)

        return (
            data
            if isinstance(data, dict)
            else {}
        )

    except (
        json.JSONDecodeError,
        OSError,
        ValueError
    ):

        return {}


def save_storage(data):

    temp_file = (
        STORAGE_FILE +
        ".tmp"
    )

    with open(
        temp_file,
        "w",
        encoding="utf-8"
    ) as file:

        json.dump(
            data,
            file,
            indent=2,
            ensure_ascii=False
        )

    os.replace(
        temp_file,
        STORAGE_FILE
    )


# ============================================================
# CHROMADB
# ============================================================

chroma_client = chromadb.PersistentClient(
    path=CHROMA_PATH
)

collection = (
    chroma_client.get_or_create_collection(
        name="cheelchat_sessions"
    )
)


# ============================================================
# EMBEDDING MODEL
# ============================================================

print(
    "Loading embedding model..."
)

embedding_model = SentenceTransformer(
    "sentence-transformers/all-MiniLM-L6-v2"
)

print(
    "Embedding model loaded."
)

print(
    "Embedding dimension:",
    embedding_model.get_sentence_embedding_dimension()
)


# ============================================================
# CHUNKING
# ============================================================

text_splitter = RecursiveCharacterTextSplitter(
    chunk_size=500,
    chunk_overlap=50
)


# ============================================================
# SESSION NORMALIZATION
# ============================================================

SUPPORTED_PLATFORMS = (
    "chatgpt",
    "claude"
)

CLAUDE_CHAT_PREFIX = (
    "https://claude.ai/chat/"
)


def normalize_platform(
    platform,
    session_id=""
):

    platform = str(
        platform or ""
    ).strip().lower()

    if platform in SUPPORTED_PLATFORMS:
        return platform

    if "claude.ai/" in str(
        session_id or ""
    ):
        return "claude"

    return "chatgpt"


def normalize_session_id(
    session_id
):

    session_id = str(
        session_id or ""
    ).strip()

    if not session_id:
        return ""

    session_id = (
        session_id
        .split("?", 1)[0]
        .split("#", 1)[0]
    )

    if "claude.ai/chat/" in session_id:

        conversation_id = (
            session_id
            .split("claude.ai/chat/", 1)[1]
            .strip("/")
        )

        if conversation_id:

            return (
                CLAUDE_CHAT_PREFIX
                + conversation_id
            )

        return session_id.rstrip("/")

    if "/c/" in session_id:

        conversation_id = (
            session_id
            .split("/c/", 1)[1]
            .strip("/")
        )

        if conversation_id:

            return (
                "https://chatgpt.com/c/"
                + conversation_id
            )

    return session_id.rstrip("/")


def normalize_session(
    session_data
):

    if isinstance(
        session_data,
        list
    ):

        return {
            "title": "",
            "messages": session_data,
            "last_seen": ""
        }

    if isinstance(
        session_data,
        dict
    ):

        session_data.setdefault(
            "title",
            ""
        )

        session_data.setdefault(
            "messages",
            []
        )

        session_data.setdefault(
            "last_seen",
            ""
        )

        session_data.setdefault(
            "platform",
            ""
        )

        return session_data

    return {
        "title": "",
        "messages": [],
        "last_seen": ""
    }


def is_test_session(
    session_id
):

    session_id = normalize_session_id(
        session_id
    )

    return (
        "/c/test-" in session_id
        or "/c/test_" in session_id
    )


# ============================================================
# EMBEDDING CHECK
# ============================================================

def _session_has_embeddings(
    session_id
):

    try:

        result = collection.get(
            where={
                "session_id":
                    normalize_session_id(
                        session_id
                    )
            },
            limit=1
        )

        return bool(
            result.get("ids")
        )

    except Exception:

        return False


# ============================================================
# PROCESS / REBUILD EMBEDDINGS
# ============================================================

def process_session(
    session_id,
    messages,
    platform=""
):

    session_id = normalize_session_id(
        session_id
    )

    platform = normalize_platform(
        platform,
        session_id
    )

    if (
        not session_id
        or is_test_session(session_id)
    ):

        return 0


    if not messages:

        try:

            collection.delete(
                where={
                    "session_id":
                        session_id
                }
            )

        except Exception:
            pass

        return 0


    conversation_parts = []


    for message in messages:

        if not isinstance(
            message,
            dict
        ):
            continue

        role = str(
            message.get(
                "role",
                "user"
            )
        ).strip().capitalize()

        content = str(
            message.get(
                "content",
                ""
            )
        ).strip()

        if not content:
            continue

        conversation_parts.append(
            f"{role}: {content}"
        )


    conversation_text = (
        "\n\n".join(
            conversation_parts
        )
    )


    chunks = (
        text_splitter.split_text(
            conversation_text
        )
    )


    try:

        collection.delete(
            where={
                "session_id":
                    session_id
            }
        )

    except Exception as error:

        print(
            "Could not delete old chunks:",
            error
        )


    if not chunks:
        return 0


    embeddings = (
        embedding_model.encode(
            chunks
        )
    )


    ids = []
    metadatas = []


    for index, chunk in enumerate(
        chunks
    ):

        raw_id = (
            f"{session_id}|"
            f"{index}|"
            f"{chunk}"
        )

        chunk_id = hashlib.md5(
            raw_id.encode(
                "utf-8"
            )
        ).hexdigest()


        ids.append(
            chunk_id
        )


        metadatas.append(
            {
                "session_id":
                    session_id,

                "platform":
                    platform,

                "chunk_index":
                    index,

                "timestamp":
                    datetime.now().isoformat(),

                "chunk_id":
                    chunk_id
            }
        )


    collection.add(
        ids=ids,
        documents=chunks,
        embeddings=embeddings.tolist(),
        metadatas=metadatas
    )


    print(
        f"Stored {len(chunks)} chunks for "
        f"session {session_id[:45]}..."
    )


    return len(chunks)


# ============================================================
# INGEST
# ============================================================

@app.post("/ingest")
async def ingest_chat(
    payload: ChatPayload
):

    session_id = normalize_session_id(
        payload.session_id
    )

    title = (
        payload.title or ""
    ).strip()

    role = (
        payload.role or ""
    ).strip()

    content = (
        payload.content or ""
    ).strip()

    platform = normalize_platform(
        payload.platform,
        session_id
    )


    if not session_id:

        return {
            "status":
                "ignored",

            "reason":
                "missing session_id"
        }


    if is_test_session(
        session_id
    ):

        return {
            "status":
                "ignored",

            "reason":
                "test_session"
        }


    all_data = load_storage()


    session = normalize_session(
        all_data.get(
            session_id
        )
    )


    all_data[
        session_id
    ] = session

    session["platform"] = platform


    # Real conversation title only.
    if title:

        session["title"] = title

        session["last_seen"] = (
            datetime.now().isoformat()
        )


    message_added = False


    # Title-only requests do NOT create
    # messages.
    if role and content:

        message_key = (
            payload.message_key or ""
        ).strip()


        if not message_key:

            message_key = hashlib.md5(
                f"{role}|{content}".encode(
                    "utf-8"
                )
            ).hexdigest()


        exists = False


        for message in session[
            "messages"
        ]:

            if not isinstance(
                message,
                dict
            ):
                continue


            existing_key = (
                message.get(
                    "message_key",
                    ""
                )
            )


            if (
                existing_key
                and
                existing_key == message_key
            ):

                exists = True

                break


        if not exists:

            session[
                "messages"
            ].append(
                {
                    "role":
                        role,

                    "content":
                        content,

                    "message_key":
                        message_key,

                    "timestamp":
                        datetime.now().isoformat()
                }
            )

            message_added = True


        session[
            "last_seen"
        ] = datetime.now().isoformat()


    save_storage(
        all_data
    )


    chunk_count = 0


    if message_added:

        chunk_count = process_session(
            session_id,
            session["messages"],
            platform
        )


    return {
        "status":
            "success",

        "message_added":
            message_added,

        "message_count":
            len(
                session["messages"]
            ),

        "chunk_count":
            chunk_count,

        "title":
            session.get(
                "title",
                ""
            ),

        "platform":
            platform
    }


# ============================================================
# SYNC TITLES
# ============================================================

@app.post("/sync-titles")
async def sync_titles(
    batch: ConversationTitleBatch
):

    all_data = load_storage()

    updated = 0
    created = 0


    for item in batch.conversations:

        session_id = normalize_session_id(
            item.session_id
        )

        title = (
            item.title or ""
        ).strip()


        if (
            not session_id
            or not title
            or is_test_session(
                session_id
            )
        ):

            continue


        existing = all_data.get(
            session_id
        )


        session = normalize_session(
            existing
        )


        if existing is None:
            created += 1

        session["platform"] = normalize_platform(
            item.platform
            or session.get("platform", ""),
            session_id
        )


        if (
            session.get(
                "title",
                ""
            ).strip()
            != title
        ):

            session["title"] = title

            updated += 1


        # --------------------------------------------------
        # IMPORTANT FIX:
        #
        # A sidebar scan discovering/re-confirming a
        # conversation's title must NOT bump that
        # conversation's last_seen to "now". Doing so was
        # overwriting real, message-based activity timestamps
        # for every conversation touched by the scan, which
        # scrambled the dropdown ordering (it stopped
        # reflecting true recency and started reflecting scan
        # order instead).
        #
        # - If the frontend supplies a genuine per-conversation
        #   last_seen, trust it.
        # - If this conversation has never been seen before
        #   (no existing last_seen), give it a fallback
        #   timestamp so it still appears/sorts sensibly.
        # - Otherwise, leave the existing real last_seen alone.
        # --------------------------------------------------

        provided_last_seen = (
            item.last_seen or ""
        ).strip()


        if provided_last_seen:

            session["last_seen"] = provided_last_seen

        elif not session.get(
            "last_seen"
        ):

            session["last_seen"] = (
                datetime.now().isoformat()
            )

        # else: keep existing session["last_seen"] untouched.


        all_data[
            session_id
        ] = session


    if batch.conversations:

        save_storage(
            all_data
        )


    return {
        "status":
            "success",

        "received":
            len(
                batch.conversations
            ),

        "updated":
            updated,

        "created":
            created
    }


# ============================================================
# SESSIONS
# ============================================================

@app.get("/sessions")
async def get_sessions():

    all_data = load_storage()

    sessions = []


    for raw_session_id, raw_session in (
        all_data.items()
    ):

        session_id = normalize_session_id(
            raw_session_id
        )


        if (
            not session_id
            or is_test_session(
                session_id
            )
        ):

            continue


        session = normalize_session(
            raw_session
        )


        title = str(
            session.get(
                "title",
                ""
            )
        ).strip()


        messages = session.get(
            "messages",
            []
        )


        if not isinstance(
            messages,
            list
        ):

            messages = []


        # NEVER use the first user message
        # as a title.
        if not title:
            continue


        timestamp = (
            session.get(
                "last_seen",
                ""
            )
            or datetime.now().isoformat()
        )


        sessions.append(
            {
                "session_id":
                    session_id,

                "title":
                    title,

                "timestamp":
                    timestamp,

                "message_count":
                    len(messages),

                "platform":
                    normalize_platform(
                        session.get(
                            "platform",
                            ""
                        ),
                        session_id
                    ),

                "has_embeddings":
                    _session_has_embeddings(
                        session_id
                    )
            }
        )


    sessions.sort(
        key=lambda item:
            item.get(
                "timestamp",
                ""
            ),
        reverse=True
    )


    return {
        "sessions":
            sessions,

        "total":
            len(
                sessions
            )
    }


# ============================================================
# RETRIEVE
# ============================================================

@app.post("/retrieve")
async def retrieve_context(
    request: RetrieveRequest
):

    session_id = normalize_session_id(
        request.session_id
    )

    query = (
        request.query or ""
    ).strip()


    if (
        not session_id
        or not query
    ):

        return {
            "query":
                query,

            "results":
                [],

            "total_found":
                0
        }


    if is_test_session(
        session_id
    ):

        return {
            "query":
                query,

            "results":
                [],

            "total_found":
                0
        }


    if not _session_has_embeddings(
        session_id
    ):

        return {
            "query":
                query,

            "results":
                [],

            "total_found":
                0,

            "message":
                (
                    "This conversation has not "
                    "been indexed by CheelChat yet."
                )
        }


    query_embedding = (
        embedding_model.encode(
            query
        ).tolist()
    )


    limit = max(
        1,
        min(
            int(
                request.n_results
            ),
            10
        )
    )


    try:

        results = collection.query(
            query_embeddings=[
                query_embedding
            ],

            n_results=
                limit,

            where={
                "session_id":
                    session_id
            },

            include=[
                "documents",
                "metadatas",
                "distances"
            ]
        )


    except Exception as error:

        print(
            "Retrieval error:",
            error
        )

        return {
            "query":
                query,

            "results":
                [],

            "total_found":
                0,

            "message":
                "Retrieval failed."
        }


    documents = (
        results.get(
            "documents"
        ) or [[]]
    )[0]


    metadatas = (
        results.get(
            "metadatas"
        ) or [[]]
    )[0]


    distances = (
        results.get(
            "distances"
        ) or [[]]
    )[0]


    chunks = []


    for index, document in enumerate(
        documents
    ):

        chunks.append(
            {
                "text":
                    document,

                "metadata":
                    (
                        metadatas[index]
                        if index <
                        len(metadatas)
                        else {}
                    ),

                "distance":
                    (
                        distances[index]
                        if index <
                        len(distances)
                        else None
                    )
            }
        )


    return {
        "query":
            query,

        "results":
            chunks,

        "total_found":
            len(chunks)
    }


# ============================================================
# HEALTH CHECK
# ============================================================

@app.get("/")
async def root():

    return {
        "message":
            "CheelChat Backend is running! 🚀",

        "version":
            "0.7.1",

        "embedding_model":
            "sentence-transformers/all-MiniLM-L6-v2",

        "embedding_dimension":
            embedding_model.get_sentence_embedding_dimension(),

        "total_embeddings":
            collection.count()
    }


# ============================================================
# START SERVER
# ============================================================

if __name__ == "__main__":

    import uvicorn

    uvicorn.run(
        app,
        host="0.0.0.0",
        port=8000
    )