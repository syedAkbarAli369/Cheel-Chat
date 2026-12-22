"""
Semantic search check against a real ChromaDB collection.

Uses an in-memory ChromaDB collection and a temporary storage
file, so the real chroma_db/ folder and chat_storage.json are
never touched.

Run from the backend folder:
    python test_semantic_search.py
"""

import asyncio
import os
import tempfile

import chromadb

import main


CHATGPT_SESSION = "https://chatgpt.com/c/semantic-test-gpt"
CLAUDE_SESSION = "https://claude.ai/chat/0f6b1d2e-aaaa-bbbb-cccc-123456789abc"
UNINDEXED_SESSION = "https://chatgpt.com/c/semantic-test-missing"


def check(condition, label):

    print(("PASS  " if condition else "FAIL  ") + label)

    if not condition:
        raise SystemExit(1)


def setup_isolated_storage():

    temp_dir = tempfile.mkdtemp(prefix="cheelchat_test_")

    main.STORAGE_FILE = os.path.join(temp_dir, "chat_storage.json")

    main.collection = chromadb.EphemeralClient().get_or_create_collection(
        name="cheelchat_semantic_test"
    )

    return temp_dir


def ingest(session_id, title, role, content, platform=""):

    return asyncio.run(
        main.ingest_chat(
            main.ChatPayload(
                session_id=session_id,
                title=title,
                role=role,
                content=content,
                platform=platform,
            )
        )
    )


def retrieve(**kwargs):

    return asyncio.run(
        main.retrieve_context(
            main.RetrieveRequest(**kwargs)
        )
    )


def run():

    temp_dir = setup_isolated_storage()

    print("Temporary storage:", temp_dir)

    # Empty index must not crash.
    empty = retrieve(query="anything")
    check(empty["results"] == [], "empty collection returns no results")
    check("message" in empty, "empty collection returns a message")

    ingest(
        CHATGPT_SESSION, "Pasta dinner", "user",
        "What is a good recipe for spaghetti carbonara with eggs and pecorino?",
    )
    ingest(
        CHATGPT_SESSION, "Pasta dinner", "assistant",
        "Cook the spaghetti, fry guanciale, then mix eggs and pecorino off the heat.",
    )
    ingest(
        CLAUDE_SESSION, "FastAPI CORS", "user",
        "How do I enable CORS in FastAPI for a Chrome extension?",
        platform="claude",
    )
    ingest(
        CLAUDE_SESSION, "FastAPI CORS", "assistant",
        "Add CORSMiddleware with allow_origins set to the origins you need.",
        platform="claude",
    )

    # All sessions: omitted, null and empty list.
    for label, kwargs in (
        ("omitted", {}),
        ("null", {"session_ids": None}),
        ("empty list", {"session_ids": []}),
    ):

        data = retrieve(query="CORS middleware in FastAPI", n_results=5, **kwargs)
        found = {item["session_id"] for item in data["results"]}

        check(
            found == {CHATGPT_SESSION, CLAUDE_SESSION},
            f"all-sessions search ({label}) covers both conversations",
        )

        check(
            data["results"][0]["session_id"] == CLAUDE_SESSION,
            f"all-sessions search ({label}) ranks the CORS chat first",
        )

    data = retrieve(query="CORS middleware in FastAPI", n_results=5)
    distances = [item["distance"] for item in data["results"]]
    check(distances == sorted(distances), "results sorted by distance ascending")

    first = data["results"][0]
    check(
        set(first) == {
            "session_id", "title", "platform",
            "chunk_index", "chunk_text", "distance",
        },
        "result rows have exactly the documented fields",
    )
    check(first["title"] == "FastAPI CORS", "title comes from storage")
    check(first["platform"] == "claude", "platform comes from chunk metadata")

    # Filtered: one session.
    data = retrieve(query="CORS middleware", session_ids=[CHATGPT_SESSION], n_results=5)
    check(
        {item["session_id"] for item in data["results"]} == {CHATGPT_SESSION},
        "filter to one session returns only that session",
    )

    # Filtered: several sessions ($in).
    data = retrieve(
        query="eggs and cheese",
        session_ids=[CHATGPT_SESSION, CLAUDE_SESSION],
        n_results=5,
    )
    check(
        {item["session_id"] for item in data["results"]} == {CHATGPT_SESSION, CLAUDE_SESSION},
        "filter to two sessions uses both",
    )
    check(data["results"][0]["session_id"] == CHATGPT_SESSION, "pasta chat ranks first for eggs")

    # Filter list with an unindexed id mixed in.
    data = retrieve(query="pasta", session_ids=[CHATGPT_SESSION, UNINDEXED_SESSION])
    check(
        {item["session_id"] for item in data["results"]} == {CHATGPT_SESSION},
        "unindexed ids in the filter are skipped",
    )

    # Only unindexed ids.
    data = retrieve(query="pasta", session_ids=[UNINDEXED_SESSION])
    check(data["results"] == [] and "message" in data, "unindexed-only filter returns a message")

    # Legacy single session_id body.
    data = retrieve(session_id=CLAUDE_SESSION, query="CORS", n_results=3)
    check(
        data["results"]
        and {item["session_id"] for item in data["results"]} == {CLAUDE_SESSION},
        "legacy {session_id} body still works",
    )

    # n_results limit.
    data = retrieve(query="anything", n_results=1)
    check(len(data["results"]) == 1, "n_results limits the result count")

    # GET /search.
    data = asyncio.run(main.search_all(q="carbonara", n_results=2))
    check(
        data["results"] and data["results"][0]["session_id"] == CHATGPT_SESSION,
        "GET /search searches all conversations",
    )
    check(len(data["results"]) <= 2, "GET /search respects n_results")

    empty_query = asyncio.run(main.search_all(q="", n_results=3))
    check(empty_query["results"] == [], "GET /search with empty q returns nothing")

    print("\nAll semantic search checks passed.")


if __name__ == "__main__":
    run()
