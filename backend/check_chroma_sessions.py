"""
Lists the conversations stored in the local ChromaDB.

Works from any folder: the database path is resolved next to
this script (backend/chroma_db), the same place main.py uses.

    python check_chroma_sessions.py
"""

import os
import sys

import chromadb


CHROMA_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "chroma_db"
)

COLLECTION_NAME = "cheelchat_sessions"


def main():

    client = chromadb.PersistentClient(path=CHROMA_PATH)

    collection = client.get_or_create_collection(COLLECTION_NAME)

    total = collection.count()

    print("Database:", CHROMA_PATH)
    print("Total chunks:", total)

    if total == 0:
        print()
        print("No data yet - capture some chats first.")
        return 0

    data = collection.get(include=["metadatas"])

    sessions = {}

    for metadata in data.get("metadatas") or []:

        if not metadata or "session_id" not in metadata:
            continue

        session_id = metadata["session_id"]
        platform = metadata.get("platform", "?")

        entry = sessions.setdefault(session_id, [platform, 0])
        entry[1] += 1

    print()
    print("Sessions stored in ChromaDB:")

    for session_id, (platform, count) in sorted(sessions.items()):
        print(f"- [{platform}] {session_id}  ({count} chunks)")

    print()
    print("Total unique sessions:", len(sessions))

    return 0


if __name__ == "__main__":
    sys.exit(main())
