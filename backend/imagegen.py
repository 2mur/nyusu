"""
Nyusu v2 Dual-Tier Image Generation Pipeline (Takeshi Obata Shading Aesthetic).

Tier 1 — Google Gemini API (`gemini-3.1-flash-lite-image`):
  * Generates ONLY 1 large composite centerpiece illustration per day per category
    (`1` Geopolitics + `1` Finance = max 2 Gemini images/day).
  * Synthesizes a purely allegorical, safety-hardened scene combining the day's top
    stories (zero real political figures, zero graphic violence) via `gemini-3.5-flash-lite`.
  * Stored at `GCS/images/centerpiece_{date}_{domain}.png` and Firestore `daily_editions/{date}_{domain}`.

Tier 2 — Hugging Face Inference API (`Tongyi-MAI/Z-Image-Turbo` via `fal-ai`):
  * Generates up to `MAX_HF_ARTICLE_IMAGES=5` individual article illustrations per day
    in the same Takeshi Obata fine ink cross-hatching & chiaroscuro shading style.
  * Stored at `GCS/images/{cluster_id}.png` and Firestore `daily_news/{cluster_id}.image_url`.
"""

import json
import os
import re
from datetime import datetime
from io import BytesIO
from dotenv import load_dotenv
from google import genai
from google.cloud import firestore, storage
from google.genai import types
from PIL import Image

load_dotenv()

# --- CONFIGURATION ---
GCS_BUCKET = os.environ.get("GCS_BUCKET_NAME")
GOOGLE_API_KEY = os.environ.get("GOOGLE_API_KEY")
HF_TOKEN = os.environ.get("HF_TOKEN")

# Tier 1: Google Gemini (1 composite centerpiece per day per category)
GEMINI_IMAGE_MODEL = os.environ.get("IMAGE_MODEL", "gemini-3.1-flash-lite-image")
CENTERPIECE_PROMPT_MODEL = os.environ.get("EXTRACT_MODEL", "gemini-3.5-flash-lite")
CENTERPIECE_ASPECT_RATIO = os.environ.get("CENTERPIECE_ASPECT_RATIO", "16:9")

# Tier 2: Hugging Face Z-Image (5 individual article images per day)
HF_IMAGE_MODEL = os.environ.get("HF_IMAGE_MODEL", "Tongyi-MAI/Z-Image-Turbo")
HF_PROVIDER = os.environ.get("HF_IMAGE_PROVIDER", "fal-ai")
MAX_HF_ARTICLE_IMAGES = int(os.environ.get("MAX_HF_ARTICLE_IMAGES", "5"))
MAX_PROMPT_LENGTH = 850

# Takeshi Obata signature shading & monochrome chiaroscuro style suffixes
OBATA_STYLE_BY_DOMAIN = {
    "geopolitics": (
        "Illustrated in the signature manga art style of Takeshi Obata, emphasizing his meticulous "
        "fine-pen ink cross-hatching, razor-sharp chiaroscuro shading, deep obsidian shadow washes, "
        "and dramatic high-contrast monochrome linework. Austere gothic thriller atmosphere, subtle "
        "piercing crimson-red focal light, symbolic architectural and strategic composition, no text, no watermarks."
    ),
    "finance": (
        "Illustrated in the signature manga art style of Takeshi Obata, emphasizing his meticulous "
        "fine-pen ink cross-hatching, razor-sharp chiaroscuro shading, deep obsidian shadow washes, "
        "and dramatic high-contrast monochrome linework. Austere gothic thriller atmosphere in marble "
        "vaults and darkened trading halls, subtle piercing cobalt-blue focal light, symbolic composition, "
        "no text, no watermarks."
    ),
}

# Safety-guard sanitizer: replaces graphic/violent triggers with safe atmospheric noir phrasing
# so Google's content safety filter is never tripped by news-derived prompts.
SAFETY_REPLACEMENTS = [
    (r"\b(assassination|murder|massacre|slaughter|killing|killed|kill)\b", "sudden silence"),
    (r"\b(blood|bloody|gore|corpse|dead bodies|casualties|victims)\b", "deep ink shadows"),
    (r"\b(bombing|bombed|explosion|explosions|blast|detonation|airstrike|airstrikes)\b", "dramatic shockwave light"),
    (r"\b(missile|missiles|rocket|rockets|artillery|gunfire|shooting|shootout|weapon|weapons|rifle|gun)\b", "strategic radar arcs"),
    (r"\b(warfare|battlefield|combat|invasion|attack|attacks|strike|strikes)\b", "geopolitical standoff"),
    (r"\b(terrorist|terrorism|extremist|militant)\b", "shadowed faction"),
    (r"\b(nuclear war|warhead)\b", "high-stakes deterrence"),
]


def sanitize_visual_prompt(text):
    """Strip violent/graphic terms and normalize whitespace for safe allegorical rendering."""
    cleaned = (text or "").strip()
    for pattern, replacement in SAFETY_REPLACEMENTS:
        cleaned = re.sub(pattern, replacement, cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", cleaned).strip()


def _truncate_prompt(text, max_len):
    text = (text or "").strip()
    if len(text) <= max_len:
        return text
    return text[:max_len].rsplit(" ", 1)[0].strip()


def _extract_png_bytes(response):
    """Extract inline image bytes from a Gemini generate_content response and encode as PNG."""
    candidates = getattr(response, "candidates", None) or []
    for candidate in candidates:
        content = getattr(candidate, "content", None)
        parts = getattr(content, "parts", None) or []
        for part in parts:
            inline_data = getattr(part, "inline_data", None)
            if inline_data and getattr(inline_data, "data", None):
                img = Image.open(BytesIO(inline_data.data))
                buf = BytesIO()
                img.save(buf, format="PNG")
                return buf.getvalue()
    return None


def synthesize_daily_centerpiece_prompt(genai_client, domain, domain_articles):
    """
    Use Gemini 3.5 Flash-Lite to weave the day's top stories into ONE purely allegorical,
    safety-safe composite scene with ZERO real-world politicians or violent imagery.
    """
    headlines = [
        f"- {a.get('title', '')} ({a.get('historical_parallel', '')})"
        for a in domain_articles[:7]
    ]
    prompt = f"""Synthesize the overarching tension of today's top {domain} intelligence briefings into ONE grand, purely symbolic visual tableau (2-3 vivid sentences).

STRICT SAFETY & CONTENT RULES:
1. NEVER name or depict any real-world living or historical political figure, celebrity, president, or leader.
2. NEVER depict weapons firing, explosions, blood, combat, injuries, or recognizable national flags.
3. Translate every event into timeless gothic visual metaphors (e.g., an obsidian chessboard over a glowing wireframe globe, towering cathedral-like central bank vaults, shadowed anonymous strategists silhouetted before CRT monitors, maritime chokepoint lighthouses in heavy ink rain, balanced marble scales).
4. Do NOT include art-style keywords (those are appended separately).

Today's {domain} briefings:
{chr(10).join(headlines)}"""

    try:
        resp = genai_client.models.generate_content(
            model=CENTERPIECE_PROMPT_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(temperature=0.35),
        )
        raw = (resp.text or "").strip()
        if raw:
            return sanitize_visual_prompt(raw)
    except Exception as exc:
        print(f"  [WARN] Centerpiece prompt synthesis failed ({exc}); using allegorical fallback.")

    if domain == "finance":
        return (
            "An expansive gothic central bank atrium with towering marble columns, an obsidian trading table "
            "casting stark geometric shadows, glowing monochrome yield curves reflected on glass, and antique brass scales."
        )
    return (
        "An austere shadowed strategy command hall overlooking a vast illuminated wireframe globe, "
        "obsidian chess pieces arranged across maritime chokepoints, and tall gothic windows framing storm clouds."
    )


def generate_gemini_centerpiece(genai_client, domain, domain_articles):
    """Tier 1: Generate 1 large Takeshi Obata daily centerpiece image per category via Gemini API."""
    base_prompt = synthesize_daily_centerpiece_prompt(genai_client, domain, domain_articles)
    style_suffix = OBATA_STYLE_BY_DOMAIN.get(domain, OBATA_STYLE_BY_DOMAIN["geopolitics"])
    available = MAX_PROMPT_LENGTH - len(style_suffix) - 1
    safe_prompt = f"{_truncate_prompt(base_prompt, available)} {style_suffix}".strip()

    try:
        response = genai_client.models.generate_content(
            model=GEMINI_IMAGE_MODEL,
            contents=safe_prompt,
            config=types.GenerateContentConfig(
                response_modalities=["IMAGE"],
                image_config=types.ImageConfig(aspect_ratio=CENTERPIECE_ASPECT_RATIO),
                safety_settings=[
                    types.SafetySetting(
                        category=types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                        threshold=types.HarmBlockThreshold.BLOCK_ONLY_HIGH,
                    ),
                    types.SafetySetting(
                        category=types.HarmCategory.HARM_CATEGORY_HARASSMENT,
                        threshold=types.HarmBlockThreshold.BLOCK_ONLY_HIGH,
                    ),
                ],
            ),
        )
        image_bytes = _extract_png_bytes(response)
        if not image_bytes:
            print(f"  [WARN] Gemini returned no centerpiece image for {domain} (safety filter or quota).")
        return image_bytes, safe_prompt
    except Exception as exc:
        print(f"  [WARN] Gemini Centerpiece API Error ({domain}): {exc}")
        return None, safe_prompt


def generate_hf_zimage(hf_client, base_prompt, domain="geopolitics"):
    """Tier 2: Generate individual article image via Hugging Face Z-Image in Takeshi Obata style."""
    if not hf_client:
        return None
    clean_base = sanitize_visual_prompt(base_prompt)
    style_suffix = OBATA_STYLE_BY_DOMAIN.get(domain, OBATA_STYLE_BY_DOMAIN["geopolitics"])
    available = MAX_PROMPT_LENGTH - len(style_suffix) - 1
    safe_prompt = f"{_truncate_prompt(clean_base, available)} {style_suffix}".strip()

    try:
        image = hf_client.text_to_image(
            prompt=safe_prompt,
            model=HF_IMAGE_MODEL,
            num_inference_steps=4,
            guidance_scale=0.0,
            width=1024,
            height=1024,
        )
        buf = BytesIO()
        image.save(buf, format="PNG")
        return buf.getvalue()
    except Exception as exc:
        print(f"  [WARN] Hugging Face Z-Image Error: {exc}")
        return None


def main():
    if not GCS_BUCKET:
        raise ValueError("Missing required environment variable GCS_BUCKET_NAME.")

    genai_client = genai.Client(api_key=GOOGLE_API_KEY) if GOOGLE_API_KEY else None
    hf_client = None
    if HF_TOKEN:
        from huggingface_hub import InferenceClient

        hf_client = InferenceClient(provider=HF_PROVIDER, api_key=HF_TOKEN)

    storage_client = storage.Client()
    firestore_client = firestore.Client()
    bucket = storage_client.bucket(GCS_BUCKET)

    blobs = list(bucket.list_blobs(prefix="deep_news/"))
    if not blobs:
        print("No files found in deep_news/. Exiting.")
        return

    def extract_date(blob):
        try:
            date_str = blob.name.replace("deep_news/deep_news_", "").replace(".json", "")
            return datetime.strptime(date_str, "%d_%m_%Y")
        except ValueError:
            return datetime.min

    latest_blob = max(blobs, key=extract_date)
    curr_day = latest_blob.name.replace("deep_news/deep_news_", "").replace(".json", "")
    print(
        f"Active date '{curr_day}' | Gemini Centerpiece={GEMINI_IMAGE_MODEL} (1/domain) | "
        f"HF Article Z-Image={HF_IMAGE_MODEL} (max {MAX_HF_ARTICLE_IMAGES}/day)"
    )

    articles = json.loads(latest_blob.download_as_string())

    # --- TIER 1: 1 Large Google Gemini Composite Centerpiece per Day per Category ---
    centerpiece_urls = {}
    if genai_client:
        for domain in ("geopolitics", "finance"):
            domain_articles = [a for a in articles if a.get("domain", "geopolitics") == domain]
            if not domain_articles:
                continue

            edition_doc_ref = firestore_client.collection("daily_editions").document(f"{curr_day}_{domain}")
            existing_ed = edition_doc_ref.get()
            if existing_ed.exists and (existing_ed.to_dict() or {}).get("centerpiece_image_url"):
                url = existing_ed.to_dict()["centerpiece_image_url"]
                centerpiece_urls[domain] = url
                print(f"Daily {domain} centerpiece already exists for {curr_day}. Skipping.")
                continue

            print(f"Generating 1 Gemini Takeshi Obata centerpiece for [{domain}] ({len(domain_articles)} briefings)...")
            img_bytes, used_prompt = generate_gemini_centerpiece(genai_client, domain, domain_articles)
            if img_bytes:
                blob_path = f"images/centerpiece_{curr_day}_{domain}.png"
                bucket.blob(blob_path).upload_from_string(img_bytes, content_type="image/png")
                url = f"https://storage.googleapis.com/{GCS_BUCKET}/{blob_path}"
                centerpiece_urls[domain] = url
                edition_doc_ref.set(
                    {
                        "date": curr_day,
                        "domain": domain,
                        "centerpiece_image_url": url,
                        "centerpiece_prompt": used_prompt,
                        "article_count": len(domain_articles),
                        "timestamp": firestore.SERVER_TIMESTAMP,
                    },
                    merge=True,
                )
                print(f"Uploaded daily {domain} centerpiece: {blob_path}")

    # --- TIER 2: Up to 5 Hugging Face Z-Image Article Images per Day + Firestore Publish ---
    hf_generated_count = 0
    for article in articles:
        cluster_id = article["cluster_id"]
        domain = article.get("domain", "geopolitics")
        doc_ref = firestore_client.collection("daily_news").document(cluster_id)
        doc = doc_ref.get()
        existing_data = doc.to_dict() if doc.exists else {}
        image_url = existing_data.get("image_url")

        if image_url:
            hf_generated_count += 1
        elif hf_client and hf_generated_count < MAX_HF_ARTICLE_IMAGES:
            print(f"Generating HF Z-Image [{domain}] ({hf_generated_count + 1}/{MAX_HF_ARTICLE_IMAGES}) for {cluster_id}...")
            img_bytes = generate_hf_zimage(hf_client, article.get("image_prompt", ""), domain=domain)
            if img_bytes:
                blob_path = f"images/{cluster_id}.png"
                bucket.blob(blob_path).upload_from_string(img_bytes, content_type="image/png")
                image_url = f"https://storage.googleapis.com/{GCS_BUCKET}/{blob_path}"
                hf_generated_count += 1

        doc_ref.set(
            {
                "cluster_id": cluster_id,
                "domain": domain,
                "title": article.get("title", ""),
                "summary": article.get("summary", ""),
                "date": curr_day,
                "matched_quote": article.get("matched_quote", ""),
                "source_material": article.get("source_material", ""),
                "historical_parallel": article.get("historical_parallel", ""),
                "analysis": article.get("analysis", ""),
                "graph": article.get("graph", {}),
                "narration_beats": article.get("narration_beats", []),
                "sources": article.get("sources", []),
                "image_url": image_url,
                "edition_centerpiece_url": centerpiece_urls.get(domain),
                "timestamp": firestore.SERVER_TIMESTAMP,
            },
            merge=True,
        )
        print(f"Published {cluster_id} [{domain}] to Firestore.")


if __name__ == "__main__":
    main()
