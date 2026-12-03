import os
import re
import time
import uuid
import json
import html
import xml.etree.ElementTree as ET
import requests
import numpy as np
from datetime import datetime, timezone
from google.cloud import storage
from google import genai
from google.genai import types
from dotenv import load_dotenv

# Loads from .env if present locally; ignored in Cloud Run if omitted from Dockerfile
load_dotenv()

# --- CONFIGURATION ---
THENEWSAPI_TOKEN = os.environ.get("THENEWSAPI_API_KEY")
NEWSDATA_API_KEY = os.environ.get("NEWSDATA_API_KEY")

GCS_BUCKET = os.environ.get("GCS_BUCKET_NAME")
GOOGLE_API_KEY = os.environ.get("GOOGLE_API_KEY")

# Stage 1 Models (Latest free-tier eligible / lowest-cost models)
# - TRIAGE_MODEL: fast structured domain gate (geopolitics vs finance vs reject)
# - CLUSTER_EMBEDDING_MODEL: newest Gemini embedding model for intra-day semantic clustering
TRIAGE_MODEL = os.environ.get("TRIAGE_MODEL", "gemini-3.5-flash-lite")
CLUSTER_EMBEDDING_MODEL = os.environ.get("CLUSTER_EMBEDDING_MODEL", "gemini-embedding-2")

SIMILARITY_THRESHOLD = float(os.environ.get("SIMILARITY_THRESHOLD", "0.68"))
REQUEST_TIMEOUT = int(os.environ.get("REQUEST_TIMEOUT", "15"))
MAX_RETRIES = int(os.environ.get("MAX_RETRIES", "3"))

# Free-tier API budgets (leaving generous retry headroom):
# - TheNewsAPI free tier: 100 req/day (3 articles/req) -> 35 geo + 35 finance = 70/100 req/day (~210 articles)
# - NewsData.io free tier: 200 credits/day (10 articles/credit) -> 20 geo + 20 finance = 40/200 credits (~400 articles)
NUMCALLS_THENEWS_GEO = int(os.environ.get("NUMCALLS_THENEWS_GEO", "35"))
NUMCALLS_THENEWS_FIN = int(os.environ.get("NUMCALLS_THENEWS_FIN", "35"))
NUMCALLS_NEWSDATA_GEO = int(os.environ.get("NUMCALLS_NEWSDATA_GEO", "20"))
NUMCALLS_NEWSDATA_FIN = int(os.environ.get("NUMCALLS_NEWSDATA_FIN", "20"))

# Zero-key, unlimited free high-signal RSS feeds (stdlib XML parser — zero extra dependencies)
FREE_RSS_FEEDS = [
    # Geopolitics
    ("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml"),
    ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml"),
    ("Defense One", "https://www.defenseone.com/rss/all/"),
    ("Guardian World", "https://www.theguardian.com/world/rss"),
    # Finance & Macro
    ("CNBC Economy", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258"),
    ("CNBC Finance", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664"),
    ("ECB Press", "https://www.ecb.europa.eu/rss/press.html"),
    ("Federal Reserve", "https://www.federalreserve.gov/feeds/press_all.xml"),
    ("BIS Press", "https://www.bis.org/doclist/all_pressrels.rss"),
]
RSS_MAX_ITEMS_PER_FEED = int(os.environ.get("RSS_MAX_ITEMS_PER_FEED", "25"))

# Fast pre-filter before LLM triage to reduce unnecessary token volume
GEOPOLITICS_KEYWORDS = [
    "china", "iran", "russia", "ukraine", "israel", "gaza", "taiwan", "nato",
    "war", "conflict", "military", "attack", "strike", "missile", "troops",
    "geopolitical", "sanctions", "diplomacy", "treaty", "border", "alliance",
    "nuclear", "defense", "sovereignty", "coup", "ceasefire", "navy", "strait",
    "pentagon", "kremlin", "beijing", "tehran", "kyiv", "pyongyang", "embargo",
]

FINANCE_KEYWORDS = [
    "fed", "federal reserve", "ecb", "central bank", "interest rate", "inflation",
    "treasury", "bond", "yield", "tariff", "tariffs", "trade war", "currency",
    "dollar", "yuan", "gold", "oil", "opec", "recession", "gdp", "sovereign debt",
    "default", "imf", "world bank", "market", "equities", "banking", "liquidity",
    "semiconductor", "supply chain", "export control", "commodities", "energy price",
    "credit", "fiscal", "deficit", "wall street", "etf", "bitcoin", "crypto",
]

PREFILTER_PATTERN = re.compile(
    r"\b(?:" + "|".join(re.escape(kw) for kw in (GEOPOLITICS_KEYWORDS + FINANCE_KEYWORDS)) + r")\b",
    re.IGNORECASE,
)

TRIAGE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "decisions": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "id": {"type": "STRING"},
                    "domain": {
                        "type": "STRING",
                        "enum": ["geopolitics", "finance", "reject"],
                        "description": "Strictly 'geopolitics' for international relations/security/military/statecraft, 'finance' for macroeconomics/markets/central banks/trade/commodities, or 'reject' for domestic trivia, sports, entertainment, local crime, or celebrity news.",
                    },
                },
                "required": ["id", "domain"],
            },
        }
    },
    "required": ["decisions"],
}


def _get_json_with_retry(session, url, params):
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            response = session.get(url, params=params, timeout=REQUEST_TIMEOUT)
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as exc:
            if attempt == MAX_RETRIES:
                print(f"  [WARN] Request failed after {MAX_RETRIES} attempts ({url}): {exc}")
                return None
            time.sleep(1.5 * attempt)
    return None


def _clean_text(value):
    text = html.unescape(value or "")
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _fetch_thenewsapi_slice(session, categories, max_calls):
    articles, page = [], 1
    while page <= max_calls:
        res = _get_json_with_retry(
            session,
            "https://api.thenewsapi.com/v1/news/top",
            params={
                "api_token": THENEWSAPI_TOKEN,
                "locale": "ca,gb,us",
                "categories": categories,
                "exclude_categories": "sports,health,entertainment,food,travel",
                "language": "en",
                "limit": 3,
                "page": page,
            },
        )
        if not res:
            break
        for item in res.get("data") or []:
            title = _clean_text(item.get("title"))
            if not title:
                continue
            articles.append({
                "id": str(uuid.uuid4()),
                "title": title,
                "summary": _clean_text(item.get("description")),
                "url": _clean_text(item.get("url")),
                "source": _clean_text(item.get("source")) or "Unknown",
                "original_source_api": "thenewsapi",
            })
        if res.get("meta", {}).get("returned", 0) < 3:
            break
        page += 1
    return articles


def fetch_thenewsapi(session):
    if not THENEWSAPI_TOKEN:
        return []
    geo = _fetch_thenewsapi_slice(session, "politics,general", NUMCALLS_THENEWS_GEO)
    fin = _fetch_thenewsapi_slice(session, "business", NUMCALLS_THENEWS_FIN)
    return geo + fin


def _fetch_newsdataio_slice(session, category, max_calls):
    articles, calls, next_page = [], 0, None
    while calls < max_calls:
        params = {
            "apikey": NEWSDATA_API_KEY,
            "country": "ca,gb,us",
            "language": "en",
            "category": category,
        }
        if next_page:
            params["page"] = next_page
        res = _get_json_with_retry(session, "https://newsdata.io/api/1/latest", params=params)
        if not res:
            break
        for item in res.get("results") or []:
            title = _clean_text(item.get("title"))
            if not title:
                continue
            articles.append({
                "id": str(uuid.uuid4()),
                "title": title,
                "summary": _clean_text(item.get("description")),
                "url": _clean_text(item.get("link")),
                "source": _clean_text(item.get("source_id")) or "Unknown",
                "original_source_api": "newsdata.io",
            })
        next_page = res.get("nextPage")
        if not next_page:
            break
        calls += 1
    return articles


def fetch_newsdataio(session):
    if not NEWSDATA_API_KEY:
        return []
    geo = _fetch_newsdataio_slice(session, "world,politics", NUMCALLS_NEWSDATA_GEO)
    fin = _fetch_newsdataio_slice(session, "business", NUMCALLS_NEWSDATA_FIN)
    return geo + fin


def fetch_rss_feeds(session):
    """Fetch unlimited, zero-API-key Geopolitics & Finance RSS/Atom feeds via stdlib XML parser."""
    articles = []
    headers = {"User-Agent": "NyusuIntelBot/2.0 (+https://nyusufu.web.app)"}
    for source_name, feed_url in FREE_RSS_FEEDS:
        try:
            resp = session.get(feed_url, headers=headers, timeout=REQUEST_TIMEOUT)
            resp.raise_for_status()
            root = ET.fromstring(resp.content)
        except Exception as exc:
            print(f"  [WARN] RSS feed skipped ({source_name}): {exc}")
            continue

        # Support both RSS <item> and Atom <entry>
        items = root.findall(".//item")
        is_atom = False
        if not items:
            items = root.findall(".//{http://www.w3.org/2005/Atom}entry")
            is_atom = True

        count = 0
        for elem in items[:RSS_MAX_ITEMS_PER_FEED]:
            if is_atom:
                title_el = elem.find("{http://www.w3.org/2005/Atom}title")
                desc_el = (
                    elem.find("{http://www.w3.org/2005/Atom}summary")
                    or elem.find("{http://www.w3.org/2005/Atom}content")
                )
                link_el = elem.find("{http://www.w3.org/2005/Atom}link")
                link = link_el.attrib.get("href", "") if link_el is not None else ""
            else:
                title_el = elem.find("title")
                desc_el = elem.find("description")
                link_el = elem.find("link")
                link = link_el.text if link_el is not None else ""

            title = _clean_text(title_el.text if title_el is not None else "")
            if not title:
                continue
            summary = _clean_text(desc_el.text if desc_el is not None else "")
            articles.append({
                "id": str(uuid.uuid4()),
                "title": title,
                "summary": summary[:600],
                "url": _clean_text(link),
                "source": source_name,
                "original_source_api": "rss",
            })
            count += 1
        print(f"  [RSS] {source_name}: {count} items")
    return articles


def deduplicate_articles(articles):
    seen_urls, seen_titles, unique = set(), set(), []
    for article in articles:
        url = article.get("url", "").lower()
        norm_title = re.sub(r"\W+", " ", article.get("title", "").lower()).strip()
        if (url and url in seen_urls) or (norm_title and norm_title in seen_titles):
            continue
        if url:
            seen_urls.add(url)
        if norm_title:
            seen_titles.add(norm_title)
        unique.append(article)
    return unique


def prefilter_candidates(articles):
    """Fast regex pre-filter before LLM domain gating."""
    return [
        a for a in articles
        if PREFILTER_PATTERN.search(f"{a.get('title', '')} {a.get('summary', '')}")
    ]


def classify_articles_by_domain(client, articles, batch_size=40):
    """
    Use Gemini 3.5 Flash-Lite (free-tier) to strictly gate articles into:
      - 'geopolitics': international relations, defense, war, diplomacy, statecraft
      - 'finance': macroeconomics, central banks, markets, tariffs/trade, commodities, debt
      - 'reject': domestic gossip, local crime, sports, celebrity, fluff
    """
    classified = {"geopolitics": [], "finance": []}
    for i in range(0, len(articles), batch_size):
        batch = articles[i : i + batch_size]
        payload = [
            {"id": a["id"], "title": a["title"], "summary": a["summary"][:280]}
            for a in batch
        ]
        prompt = f"""Classify each news article strictly into one of three categories:
- "geopolitics": International relations, armed conflicts, military movements, foreign policy, diplomacy, national security, intelligence, alliances, sovereign territorial disputes. Reject purely domestic partisan gossip, celebrity news, sports, or local crime.
- "finance": Macroeconomics, central banks, interest rates, sovereign debt, inflation, trade/tariffs, global markets, commodities, energy supply chains, major financial regulation, banking crises.
- "reject": Anything else (lifestyle, local politics without international/macro impact, entertainment, sports, weather fluff).

Articles:
{json.dumps(payload)}"""
        try:
            response = client.models.generate_content(
                model=TRIAGE_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=TRIAGE_SCHEMA,
                    temperature=0,
                ),
            )
            decisions = json.loads(response.text).get("decisions", [])
            decision_map = {d["id"]: d["domain"] for d in decisions}
            for article in batch:
                dom = decision_map.get(article["id"], "reject")
                if dom in classified:
                    article["domain"] = dom
                    classified[dom].append(article)
        except Exception as exc:
            print(f"  [WARN] LLM triage batch failed ({exc}); falling back to keyword domain split.")
            geo_re = re.compile(r"\b(?:" + "|".join(re.escape(k) for k in GEOPOLITICS_KEYWORDS) + r")\b", re.I)
            fin_re = re.compile(r"\b(?:" + "|".join(re.escape(k) for k in FINANCE_KEYWORDS) + r")\b", re.I)
            for article in batch:
                txt = f"{article['title']} {article['summary']}"
                if geo_re.search(txt):
                    article["domain"] = "geopolitics"
                    classified["geopolitics"].append(article)
                elif fin_re.search(txt):
                    article["domain"] = "finance"
                    classified["finance"].append(article)
    return classified


def embed_texts(client, texts):
    """Generate L2-normalized embeddings using gemini-embedding-2 for semantic clustering."""
    batch_size = 100
    all_embeddings = []
    for i in range(0, len(texts), batch_size):
        batch = texts[i : i + batch_size]
        response = client.models.embed_content(
            model=CLUSTER_EMBEDDING_MODEL,
            contents=batch,
            config=types.EmbedContentConfig(output_dimensionality=1536),
        )
        all_embeddings.extend([emb.values for emb in response.embeddings])

    matrix = np.array(all_embeddings, dtype=np.float32)
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix / np.maximum(norms, 1e-12)


def cluster_domain_articles(client, articles, domain):
    if not articles:
        return []

    texts = [f"{a['title']}. {a['summary']}" for a in articles]
    embeddings = embed_texts(client, texts)
    cosine_scores = np.dot(embeddings, embeddings.T)

    clusters, used = [], set()
    for i in range(len(articles)):
        if i in used:
            continue
        similar_indices = np.where(cosine_scores[i] >= SIMILARITY_THRESHOLD)[0].tolist()
        group = [articles[idx] for idx in similar_indices if idx not in used]
        used.update(similar_indices)

        if group:
            clusters.append({
                "cluster_id": str(uuid.uuid4()),
                "domain": domain,
                "primary_title": group[0]["title"],
                "article_count": len(group),
                "sources": [
                    {"title": a["title"], "source": a["source"], "url": a["url"]}
                    for a in group[:5]
                ],
                "summary": "\n\n".join(
                    [f"{a['title']} ({a['source']}): {a['summary']}" for a in group]
                ),
            })
    return clusters


def main():
    if not all([GCS_BUCKET, GOOGLE_API_KEY]):
        raise ValueError("Missing required environment variables: GCS_BUCKET_NAME or GOOGLE_API_KEY.")

    curr_day = os.environ.get("TARGET_DATE") or datetime.now(timezone.utc).strftime("%d_%m_%Y")
    blob_name = f"raw_news/raw_news_{curr_day}.json"

    storage_client = storage.Client()
    bucket = storage_client.bucket(GCS_BUCKET)
    if bucket.blob(blob_name).exists():
        print(f"Today's {curr_day} news already ingested.")
        return

    with requests.Session() as session:
        raw_articles = (
            fetch_thenewsapi(session)
            + fetch_newsdataio(session)
            + fetch_rss_feeds(session)
        )

    if not raw_articles:
        print("Failed to pull articles from news APIs.")
        return

    unique = deduplicate_articles(raw_articles)
    candidates = prefilter_candidates(unique)
    if not candidates:
        print("Zero articles matched pre-filter criteria. Halting ingestion.")
        return

    client = genai.Client(api_key=GOOGLE_API_KEY)
    by_domain = classify_articles_by_domain(client, candidates)

    geo_clusters = cluster_domain_articles(client, by_domain["geopolitics"], "geopolitics")
    fin_clusters = cluster_domain_articles(client, by_domain["finance"], "finance")
    all_clusters = geo_clusters + fin_clusters

    if not all_clusters:
        print("No geopolitics or finance clusters survived triage. Halting ingestion.")
        return

    bucket.blob(blob_name).upload_from_string(
        json.dumps(all_clusters, indent=2),
        content_type="application/json",
    )
    print(
        f"Ingest complete [{curr_day}]: {len(raw_articles)} raw -> {len(unique)} unique -> "
        f"{len(geo_clusters)} geopolitics clusters + {len(fin_clusters)} finance clusters saved to {blob_name}."
    )


if __name__ == "__main__":
    main()
