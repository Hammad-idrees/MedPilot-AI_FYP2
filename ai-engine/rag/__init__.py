"""Medical literature retrieval (the retrieval half of the corrective RAG pipeline).

Phase 1: passages, chunking, MedCPT embeddings, a FAISS index and a retriever. Grading, correction and answer
generation are added on top of `Retriever` in later phases.
"""
