import chromadb

client = chromadb.PersistentClient(path="./chroma_db")

collection = client.get_collection("cheelchat_sessions")

print("Collection:", collection.name)
print("Total chunks:", collection.count())

data = collection.get(
    where={
        "session_id": "https://chatgpt.com/c/6a89e4db-2c80-83e8-94a1-e39bec6a5300"
    },
    include=["documents", "metadatas"]
)

print("Chunks for this session:", len(data["ids"]))

for i in range(min(3, len(data["ids"]))):
    print("\n--- CHUNK", i + 1, "---")
    print("ID:", data["ids"][i])
    print("Document:", data["documents"][i][:300])
    print("Metadata:", data["metadatas"][i])
