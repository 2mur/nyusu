"""
Offline Historical Book Indexer for Nyusu v2 Dual-Domain Pinecone RAG.

Usage:
  python local_book_processor.py --file books/art-of-war.txt --domain geopolitics
  python local_book_processor.py --file books/wealth-of-nations.txt --domain finance

Uses free-tier eligible `gemini-3.5-flash-lite` for structured quote/graph extraction
and `gemini-embedding-001` (3072-dim) matching the existing Pinecone index.
"""

import argparse
import json
import os
import time
import uuid
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pinecone import Pinecone
from pydantic import BaseModel, Field

load_dotenv()

PINECONE_API_KEY = os.environ.get("PINECONE_API_KEY")
PINECONE_INDEX_NAME = os.environ.get("PINECONE_INDEX_NAME")
GOOGLE_API_KEY = os.environ.get("GOOGLE_API_KEY")

EXTRACT_MODEL = os.environ.get("EXTRACT_MODEL", "gemini-3.5-flash-lite")
PINECONE_EMBEDDING_MODEL = os.environ.get("PINECONE_EMBEDDING_MODEL", "gemini-embedding-001")

BATCH_SIZE = 15
CHUNK_SIZE = 3000
CHUNK_OVERLAP = 100
RATE_LIMIT_SLEEP = 6

DEFAULT_TARGET_FILE = "cloud-news-pipeline-lite/books/art-of-war.txt"
LOCAL_PAYLOAD_DIR = "cloud-news-pipeline-lite/quote-embeddings/payloads"


class Node(BaseModel):
    id: str = Field(description="Entity or concept name.")
    label: str = Field(description="Entity type.")


class Edge(BaseModel):
    source: str = Field(description="Source node ID.")
    target: str = Field(description="Target node ID.")
    relation: str = Field(description="Relationship.")


class KnowledgeGraph(BaseModel):
    nodes: list[Node]
    edges: list[Edge]


class SingleChunkSummary(BaseModel):
    chunk_id: str = Field(description="Original chunk ID.")
    strategic_summary: str = Field(description="Summarized strategic or economic principles.")


class BatchSummaryParams(BaseModel):
    summaries: list[SingleChunkSummary]


class SingleQuoteAnalysis(BaseModel):
    chunk_id: str = Field(description="Original chunk ID.")
    source_material: str = Field(description="Author and source text/book.")
    original_quote: str = Field(description="Exact core quote.")
    meaning: str = Field(description="Strategic or macroeconomic meaning.")
    graph: KnowledgeGraph


class BatchQuoteAnalysisParams(BaseModel):
    analyses: list[SingleQuoteAnalysis]


def split_text_chunks(text, chunk_size=CHUNK_SIZE, overlap=CHUNK_OVERLAP):
    """Pure-Python paragraph-aware overlapping chunker (removes external LangChain dependency)."""
    chunks = []
    start = 0
    length = len(text)
    while start < length:
        end = min(length, start + chunk_size)
        if end < length:
            split_at = text.rfind("\n\n", start + chunk_size // 2, end)
            if split_at == -1:
                split_at = text.rfind(". ", start + chunk_size // 2, end)
            if split_at != -1 and split_at > start:
                end = split_at + 1
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= length:
            break
        start = max(start + 1, end - overlap)
    return chunks


def parse_args():
    parser = argparse.ArgumentParser(description="Index a classical text into Pinecone for Nyusu v2 RAG.")
    parser.add_argument("--file", default=DEFAULT_TARGET_FILE, help="Path to plain-text book file.")
    parser.add_argument(
        "--domain",
        choices=["geopolitics", "finance"],
        default="geopolitics",
        help="Domain tag stored in Pinecone metadata.",
    )
    parser.add_argument("--source-name", default="", help="Optional override for source_material title.")
    return parser.parse_args()


def main():
    args = parse_args()
    if not all([GOOGLE_API_KEY, PINECONE_API_KEY, PINECONE_INDEX_NAME]):
        raise ValueError("Missing GOOGLE_API_KEY, PINECONE_API_KEY, or PINECONE_INDEX_NAME in .env file.")

    if not os.path.exists(args.file):
        raise FileNotFoundError(f"Missing file: {args.file}")

    client = genai.Client(api_key=GOOGLE_API_KEY)
    pc = Pinecone(api_key=PINECONE_API_KEY)
    index = pc.Index(PINECONE_INDEX_NAME)

    book_title = args.source_name.strip() or os.path.splitext(os.path.basename(args.file))[0].replace("-", " ").title()
    domain_focus = (
        "economic history, monetary stability, trade, credit cycles, and market dynamics"
        if args.domain == "finance"
        else "geopolitical strategy, statecraft, deterrence, alliances, and conflict"
    )
    print(f"Indexing [{args.domain}] '{book_title}' (extract={EXTRACT_MODEL}, embed={PINECONE_EMBEDDING_MODEL})")

    with open(args.file, "r", encoding="utf-8") as f:
        raw_text = f.read()
    docs = split_text_chunks(raw_text, CHUNK_SIZE, CHUNK_OVERLAP)

    os.makedirs(LOCAL_PAYLOAD_DIR, exist_ok=True)
    total_batches = (len(docs) + BATCH_SIZE - 1) // BATCH_SIZE

    for i in range(0, len(docs), BATCH_SIZE):
        batch_num = (i // BATCH_SIZE) + 1
        print(f"\nProcessing batch {batch_num}/{total_batches}...")
        batch_input = [
            {"chunk_id": f"chunk_{i + j}", "text": d}
            for j, d in enumerate(docs[i : i + BATCH_SIZE])
        ]

        try:
            summary_prompt = (
                f"Analyze this JSON list of text chunks focusing on {domain_focus}. "
                f"Extract and summarize core principles and profound quotes. Maintain chunk_id.\n\n"
                f"{json.dumps(batch_input)}"
            )
            summary_response = client.models.generate_content(
                model=EXTRACT_MODEL,
                contents=summary_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=BatchSummaryParams,
                    temperature=0,
                ),
            )

            extractor_prompt = (
                f"Analyze this JSON list of summaries. Identify the core quote, explain its meaning for "
                f"{domain_focus}, and map concepts as a strict knowledge graph. Set 'source_material' to "
                f"'{book_title}'. Maintain chunk_id. Return empty graph if no timeless principle exists.\n\n"
                f"{summary_response.text}"
            )
            analysis_response = client.models.generate_content(
                model=EXTRACT_MODEL,
                contents=extractor_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=BatchQuoteAnalysisParams,
                    temperature=0,
                ),
            )
            analyses_data = json.loads(analysis_response.text)

            pinecone_vectors = []
            for analysis in analyses_data.get("analyses", []):
                if not analysis.get("graph", {}).get("edges"):
                    continue

                quote_id = f"{args.domain[:3]}_{uuid.uuid4().hex[:8]}"
                local_json_path = os.path.join(LOCAL_PAYLOAD_DIR, f"{quote_id}.json")
                with open(local_json_path, "w", encoding="utf-8") as f:
                    json.dump({**analysis, "domain": args.domain}, f, indent=2)

                meaning_text = analysis.get("meaning", "")
                emb_res = client.models.embed_content(
                    model=PINECONE_EMBEDDING_MODEL,
                    contents=meaning_text,
                    config=types.EmbedContentConfig(output_dimensionality=3072),
                )
                vector_values = emb_res.embeddings[0].values

                pinecone_vectors.append({
                    "id": quote_id,
                    "values": vector_values,
                    "metadata": {
                        "domain": args.domain,
                        "original_quote": analysis.get("original_quote", ""),
                        "source_material": analysis.get("source_material", ""),
                        "meaning": meaning_text,
                    },
                })

            if pinecone_vectors:
                index.upsert(vectors=pinecone_vectors)
                print(f"  Upserted {len(pinecone_vectors)} [{args.domain}] quotes to Pinecone.")

        except Exception as exc:
            print(f"  Error processing batch {batch_num}: {exc}")

        time.sleep(RATE_LIMIT_SLEEP)

    print("\nBook ingestion complete.")


if __name__ == "__main__":
    main()
