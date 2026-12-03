import os
import json
from datetime import datetime
from google.cloud import storage
from google import genai
from google.genai import types
from pinecone import Pinecone
from dotenv import load_dotenv

# Loads from .env if present locally; ignored in Cloud Run if omitted from Dockerfile
load_dotenv()

# --- CONFIGURATION ---
GCS_BUCKET = os.environ.get("GCS_BUCKET_NAME")
GOOGLE_API_KEY = os.environ.get("GOOGLE_API_KEY")

# Multi-Model Tiering (All active late-2026 free-tier eligible models):
# 1. EXTRACT_MODEL (gemini-3.5-flash-lite): Fast, cheap structured summary consolidation & Knowledge Graph extraction
# 2. REASONING_MODEL (gemini-3.8-flash): Stronger historical-parallel deduction & comparative strategic analysis
# 3. PINECONE_EMBEDDING_MODEL (gemini-embedding-001): Kept matched to existing 3072-dim Pinecone index vectors
EXTRACT_MODEL = os.environ.get("EXTRACT_MODEL", "gemini-3.5-flash-lite")
REASONING_MODEL = os.environ.get("REASONING_MODEL", "gemini-3.8-flash")
PINECONE_EMBEDDING_MODEL = os.environ.get("PINECONE_EMBEDDING_MODEL", os.environ.get("EMBEDDING_MODEL", "gemini-embedding-001"))
STYLE_CONFIG = os.environ.get("STYLE_CONFIG", "").strip()

PINECONE_API_KEY = os.environ.get("PINECONE_API_KEY")
PINECONE_INDEX_NAME = os.environ.get("PINECONE_INDEX_NAME")
PINECONE_THRESHOLD = float(os.environ.get("PINECONE_THRESHOLD", "0.6"))

# Pass 1 Schema: Fast structured consolidation + Knowledge Graph (gemini-3.5-flash-lite)
EXTRACT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "extractions": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "cluster_id": {"type": "STRING"},
                    "consolidated_summary": {
                        "type": "STRING",
                        "description": "A single, crisp intelligence brief removing redundancies from concatenated reports.",
                    },
                    "graph": {
                        "type": "OBJECT",
                        "properties": {
                            "nodes": {
                                "type": "ARRAY",
                                "items": {
                                    "type": "OBJECT",
                                    "properties": {
                                        "id": {"type": "STRING", "description": "Canonical entity name."},
                                        "label": {
                                            "type": "STRING",
                                            "enum": ["State", "Leader", "Military", "Organization", "Location", "Market", "Event"],
                                        },
                                        "country": {
                                            "type": "STRING",
                                            "description": "Primary country or maritime theater where this entity is located (e.g. 'United States', 'China', 'Iran', 'Ukraine', 'Russia', 'Israel', 'United Kingdom', 'European Union', 'Switzerland', 'Strait of Hormuz').",
                                        },
                                    },
                                    "required": ["id", "label", "country"],
                                },
                            },
                            "edges": {
                                "type": "ARRAY",
                                "items": {
                                    "type": "OBJECT",
                                    "properties": {
                                        "source": {"type": "STRING"},
                                        "target": {"type": "STRING"},
                                        "relation": {"type": "STRING", "description": "Concise 2-4 word action verb phrase."},
                                    },
                                    "required": ["source", "target", "relation"],
                                },
                            },
                        },
                        "required": ["nodes", "edges"],
                    },
                    "narration_beats": {
                        "type": "ARRAY",
                        "description": "Exactly 4 short spoken narration beats locked to the primary headline edge for animated map choreography: [subject_a, subject_b, action, context].",
                        "items": {
                            "type": "OBJECT",
                            "properties": {
                                "type": {
                                    "type": "STRING",
                                    "enum": ["subject_a", "subject_b", "action", "context"],
                                },
                                "entity_id": {
                                    "type": "STRING",
                                    "description": "Matching node id for subject_a or subject_b beats (empty for action/context).",
                                },
                                "source": {
                                    "type": "STRING",
                                    "description": "Primary edge source node id (for action beat).",
                                },
                                "target": {
                                    "type": "STRING",
                                    "description": "Primary edge target node id (for action beat).",
                                },
                                "edge_label": {
                                    "type": "STRING",
                                    "description": "Concise 2-4 word action text typed onto the map link (for action beat).",
                                },
                                "text": {
                                    "type": "STRING",
                                    "description": "1 crisp spoken sentence (8-18 words) for this beat.",
                                },
                            },
                            "required": ["type", "text"],
                        },
                    },
                },
                "required": ["cluster_id", "consolidated_summary", "graph", "narration_beats"],
            },
        }
    },
    "required": ["extractions"],
}

# Pass 2 Schema: Deep historical-parallel deduction + visual scene synthesis (gemini-3.8-flash)
DEDUCTION_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "deductions": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "cluster_id": {"type": "STRING"},
                    "matched_quote": {
                        "type": "STRING",
                        "description": "Exact text of the historical quote ONLY. Never include the author's name inside this string.",
                    },
                    "source_material": {
                        "type": "STRING",
                        "description": "Author and/or historical work.",
                    },
                    "historical_parallel": {
                        "type": "STRING",
                        "description": "Concise named historical parallel (e.g. 'Peloponnesian Chokepoint Blockade', '1970s Petrodollar Inflation Shock').",
                    },
                    "analysis": {
                        "type": "STRING",
                        "description": "Sharp strategic deduction explaining how past historical dynamics are repeating in today's event.",
                    },
                    "image_prompt": {
                        "type": "STRING",
                        "description": "Safe, atmospheric scene description illustrating the dynamic entity relationship without real politician names or art-style keywords.",
                    },
                },
                "required": [
                    "cluster_id",
                    "matched_quote",
                    "source_material",
                    "historical_parallel",
                    "analysis",
                    "image_prompt",
                ],
            },
        }
    },
    "required": ["deductions"],
}


def get_gcs_json(bucket, blob_name):
    blob = bucket.blob(blob_name)
    return json.loads(blob.download_as_string()) if blob.exists() else None


def chunk_list(lst, n):
    for i in range(0, len(lst), n):
        yield lst[i : i + n]


def sanitize_graph(graph):
    """Normalize node IDs/labels and drop dangling or self-referential edges."""
    if not isinstance(graph, dict):
        return {"nodes": [], "edges": []}

    seen_nodes = {}
    for node in graph.get("nodes", []):
        node_id = (node.get("id") or "").strip()
        node_label = (node.get("label") or "Entity").strip()
        node_country = (node.get("country") or "").strip()
        if node_id and node_id not in seen_nodes:
            entry = {"id": node_id, "label": node_label}
            if node_country:
                entry["country"] = node_country
            seen_nodes[node_id] = entry

    valid_edges = []
    seen_edges = set()
    for edge in graph.get("edges", []):
        src = (edge.get("source") or "").strip()
        tgt = (edge.get("target") or "").strip()
        rel = (edge.get("relation") or "").strip()
        edge_key = (src, tgt, rel)
        if src in seen_nodes and tgt in seen_nodes and src != tgt and edge_key not in seen_edges:
            seen_edges.add(edge_key)
            valid_edges.append({"source": src, "target": tgt, "relation": rel})

    return {"nodes": list(seen_nodes.values()), "edges": valid_edges}


def sanitize_narration_beats(raw_beats, title, summary, graph):
    """Ensure every new article has a clean 4-beat choreographed script aligned to its primary graph edge."""
    nodes = graph.get("nodes", [])
    edges = graph.get("edges", [])
    node_ids = {n["id"] for n in nodes}
    primary_edge = edges[0] if edges else None
    src_id = primary_edge["source"] if primary_edge else (nodes[0]["id"] if nodes else "")
    tgt_id = primary_edge["target"] if primary_edge else (nodes[1]["id"] if len(nodes) > 1 else "")
    rel_label = primary_edge["relation"] if primary_edge else "linked to"

    by_type = {}
    for beat in raw_beats or []:
        btype = (beat.get("type") or "").strip()
        text = (beat.get("text") or "").strip()
        if btype in ("subject_a", "subject_b", "action", "context") and text and btype not in by_type:
            by_type[btype] = beat

    def _valid_node(candidate, fallback):
        c = (candidate or "").strip()
        return c if c in node_ids else fallback

    s1 = by_type.get("subject_a", {})
    s2 = by_type.get("subject_b", {})
    act = by_type.get("action", {})
    ctx = by_type.get("context", {})

    s1_id = _valid_node(s1.get("entity_id"), src_id)
    s2_id = _valid_node(s2.get("entity_id"), tgt_id)
    act_src = _valid_node(act.get("source"), s1_id)
    act_tgt = _valid_node(act.get("target"), s2_id)
    act_label = (act.get("edge_label") or rel_label).strip()

    first_sentence = (summary or title or "").split(".")[0].strip()
    if first_sentence and not first_sentence.endswith("."):
        first_sentence += "."

    beats = [
        {
            "type": "subject_a",
            "entity_id": s1_id,
            "text": (s1.get("text") or f"Focus turns to {s1_id or 'the primary actor'}.").strip(),
        },
        {
            "type": "subject_b",
            "entity_id": s2_id,
            "text": (s2.get("text") or f"Across the theater, {s2_id or 'the counterpart'} enters the frame.").strip(),
        },
        {
            "type": "action",
            "source": act_src,
            "target": act_tgt,
            "edge_label": act_label,
            "text": (act.get("text") or f"{act_src} {act_label} {act_tgt}.").strip(),
        },
        {
            "type": "context",
            "text": (ctx.get("text") or first_sentence or title).strip(),
        },
    ]
    return beats


def query_rag_quote(client, index, summary_text, domain):
    """Query Pinecone RAG index (using 3072-dim gemini-embedding-001 matching stored index vectors)."""
    emb_res = client.models.embed_content(
        model=PINECONE_EMBEDDING_MODEL,
        contents=summary_text,
        config=types.EmbedContentConfig(output_dimensionality=3072),
    )
    vector = emb_res.embeddings[0].values
    pc_res = index.query(vector=vector, top_k=1, include_metadata=True)

    if pc_res.matches and pc_res.matches[0].score >= PINECONE_THRESHOLD:
        match = pc_res.matches[0].metadata or {}
        return {
            "provided_quote": match.get("original_quote", ""),
            "source_material": match.get("source_material", "Unknown"),
            "rag_score": round(float(pc_res.matches[0].score), 3),
        }

    return {
        "provided_quote": "TRIGGER_FALLBACK",
        "source_material": "N/A",
        "rag_score": 0.0,
        "fallback_hint": (
            "Choose a verified historical quote from economic history, monetary theory, or political economy (e.g. Adam Smith, Keynes, Thucydides, Machiavelli, Kindleberger, Braudel)."
            if domain == "finance"
            else "Choose a verified historical quote from classical military strategy or geopolitical history (e.g. Sun Tzu, Thucydides, Clausewitz, Plato, Wu Tzu, Sima Fa)."
        ),
    }


def main():
    if not all([GCS_BUCKET, GOOGLE_API_KEY, PINECONE_API_KEY, PINECONE_INDEX_NAME]):
        raise ValueError(
            "Missing required environment variables (GCS_BUCKET_NAME, GOOGLE_API_KEY, PINECONE_API_KEY, PINECONE_INDEX_NAME)."
        )

    client = genai.Client(api_key=GOOGLE_API_KEY)
    storage_client = storage.Client()
    pc = Pinecone(api_key=PINECONE_API_KEY)
    index = pc.Index(PINECONE_INDEX_NAME)
    bucket = storage_client.bucket(GCS_BUCKET)

    blobs = list(bucket.list_blobs(prefix="raw_news/"))
    if not blobs:
        print("No files found in raw_news/. Exiting.")
        return

    def extract_date(blob):
        try:
            date_str = blob.name.replace("raw_news/raw_news_", "").replace(".json", "")
            return datetime.strptime(date_str, "%d_%m_%Y")
        except ValueError:
            return datetime.min

    latest_blob = max(blobs, key=extract_date)
    curr_day = latest_blob.name.replace("raw_news/raw_news_", "").replace(".json", "")
    print(f"Active date '{curr_day}' | Extract={EXTRACT_MODEL} | Reasoning={REASONING_MODEL}")

    news_data = get_gcs_json(bucket, f"raw_news/raw_news_{curr_day}.json")
    if not news_data:
        print("No news found.")
        return

    output_blob = f"deep_news/deep_news_{curr_day}.json"
    existing_results = get_gcs_json(bucket, output_blob) or []
    processed_ids = {item.get("cluster_id") for item in existing_results}

    target_news = sorted(news_data, key=lambda x: x.get("article_count", 0), reverse=True)
    news_to_process = [n for n in target_news if n.get("cluster_id") not in processed_ids]

    if not news_to_process:
        print("All targeted articles already processed.")
        return

    print(f"Total clusters to process: {len(news_to_process)}")
    batch_size = 10

    for i, batch in enumerate(chunk_list(news_to_process, batch_size)):
        print(f"\nBatch {i + 1}: {len(batch)} clusters")

        # --- PASS 1: Fast Consolidation + Knowledge Graph (gemini-3.5-flash-lite) ---
        extract_input = [
            {
                "cluster_id": a["cluster_id"],
                "domain": a.get("domain", "geopolitics"),
                "raw_summary": a["summary"],
            }
            for a in batch
        ]
        extract_prompt = f"""For each news cluster:
1. Synthesize 'raw_summary' into a concise, non-redundant 'consolidated_summary' (3-4 crisp sentences).
2. Extract a clean Entity Knowledge Graph ('nodes' and 'edges') capturing core actors, institutions, markets, locations, and actions. Every edge source and target MUST exactly match a node 'id'. Keep relation labels to 2-4 words.
3. Produce 'narration_beats' — exactly 4 crisp spoken beats locked to the primary headline edge for map choreography:
   - Beat 1 ('subject_a'): Introduce the primary actor/source node ('entity_id').
   - Beat 2 ('subject_b'): Introduce the counterpart/target node ('entity_id').
   - Beat 3 ('action'): State the decisive action linking 'source' -> 'target' with 'edge_label'.
   - Beat 4 ('context'): 1 concise closing sentence on the wider strategic consequence.

Data:
{json.dumps(extract_input)}"""

        try:
            ext_resp = client.models.generate_content(
                model=EXTRACT_MODEL,
                contents=extract_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=EXTRACT_SCHEMA,
                    temperature=0,
                ),
            )
            ext_map = {
                item["cluster_id"]: item
                for item in json.loads(ext_resp.text).get("extractions", [])
            }
        except Exception as exc:
            print(f"  [ERROR] Pass 1 extraction failed: {exc}")
            continue

        # --- RAG RETRIEVAL: Match Consolidated Summary to Historical Texts ---
        deduction_payload = []
        for article in batch:
            cid = article["cluster_id"]
            extracted = ext_map.get(cid)
            if not extracted:
                continue
            domain = article.get("domain", "geopolitics")
            try:
                rag = query_rag_quote(client, index, extracted["consolidated_summary"], domain)
            except Exception as exc:
                print(f"  [WARN] Pinecone query failed for {cid}: {exc}")
                rag = {"provided_quote": "TRIGGER_FALLBACK", "source_material": "N/A", "rag_score": 0.0}

            deduction_payload.append({
                "cluster_id": cid,
                "domain": domain,
                "consolidated_summary": extracted["consolidated_summary"],
                "graph": sanitize_graph(extracted.get("graph")),
                **rag,
            })

        if not deduction_payload:
            continue

        # --- PASS 2: Historical Parallel Deduction (gemini-3.8-flash) ---
        deduction_prompt = f"""You are a cold, razor-sharp intelligence analyst synthesizing recurring historical patterns in modern geopolitics and global finance.
For EACH item:
1. Quote formatting: If 'provided_quote' is 'TRIGGER_FALLBACK', select an authentic historical quote fitting the domain (classical military/statecraft for geopolitics; economic history/political economy for finance). Put ONLY the quote text in 'matched_quote', and author/work in 'source_material'.
2. Identify a concise named 'historical_parallel' capturing what past historical pattern is echoing today.
3. Write a sharp 'analysis' connecting the modern event, its knowledge graph dynamics, and the historical parallel/quote.
4. Write a safe, evocative 'image_prompt' illustrating the structural tension in the knowledge graph (no real politician names, no graphic violence, no art style keywords). For geopolitics, emphasize shadowed war-rooms, maritime/aerial deterrence, or stark operatives; for finance, emphasize austere trading floors, vaults, central bank halls, or maritime trade conduits.

Data:
{json.dumps(deduction_payload)}"""

        try:
            ded_resp = client.models.generate_content(
                model=REASONING_MODEL,
                contents=deduction_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=DEDUCTION_SCHEMA,
                    temperature=0.1,
                ),
            )
            deductions = json.loads(ded_resp.text).get("deductions", [])
            success_count = 0

            for ded in deductions:
                cid = ded["cluster_id"]
                orig = next((n for n in batch if n["cluster_id"] == cid), None)
                ext = ext_map.get(cid)
                if not orig or not ext:
                    continue

                base_prompt = ded["image_prompt"].strip()
                full_prompt = f"{base_prompt} {STYLE_CONFIG}".strip() if STYLE_CONFIG else base_prompt

                clean_graph = sanitize_graph(ext.get("graph"))
                clean_beats = sanitize_narration_beats(
                    ext.get("narration_beats"),
                    orig.get("primary_title", "Unknown"),
                    ext["consolidated_summary"].strip(),
                    clean_graph,
                )

                existing_results.append({
                    "cluster_id": cid,
                    "domain": orig.get("domain", "geopolitics"),
                    "title": orig.get("primary_title", "Unknown"),
                    "summary": ext["consolidated_summary"].strip(),
                    "matched_quote": ded["matched_quote"].strip(),
                    "source_material": ded["source_material"].strip(),
                    "historical_parallel": ded["historical_parallel"].strip(),
                    "analysis": ded["analysis"].strip(),
                    "graph": clean_graph,
                    "narration_beats": clean_beats,
                    "sources": orig.get("sources", []),
                    "image_prompt": full_prompt,
                })
                success_count += 1

            print(f"  -> Processed {success_count} / {len(batch)} clusters.")
            bucket.blob(output_blob).upload_from_string(
                json.dumps(existing_results, indent=2),
                content_type="application/json",
            )
        except Exception as exc:
            print(f"  [ERROR] Pass 2 deduction failed for Batch {i + 1}: {exc}")

    print(f"\nInference complete. Total stored clusters: {len(existing_results)}.")


if __name__ == "__main__":
    main()
