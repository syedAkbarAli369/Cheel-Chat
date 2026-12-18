import chromadb

client = chromadb.PersistentClient(path="./chroma_db")

collection = client.get_collection("cheelchat_sessions")

print("Total chunks:", collection.count())
print()
print("Sessions stored in ChromaDB:")

data = collection.get(
    include=["metadatas"]
)

sessions = set()

for metadata in data["metadatas"]:
    if metadata and "session_id" in metadata:
        sessions.add(metadata["session_id"])

for session in sessions:
    print("-", session)

print()
print("Total unique sessions:", len(sessions))
