"""
Nyusu v2 Backend Audio Pre-Generator (Kokoro-82M · Bella).

Synthesizes each article's unified narration (`title + concise 2-sentence summary`)
using Kokoro-82M (`af_bella`) into a single lightweight mono OGG/Vorbis track (~45-70 KB per event),
uploads it to GCS across the rolling 7-day visible archive (`AUDIOGEN_WINDOW_DAYS=7`),
updates Firestore `daily_news/{cluster_id}`, and prunes GCS `audio/` blobs older than 7 days
so total audio storage stays permanently capped (~20 MB).
"""

import io
import os
import re
from datetime import datetime, timedelta, timezone
import numpy as np
from dotenv import load_dotenv
from google.cloud import firestore, storage

load_dotenv()

GCS_BUCKET = os.environ.get("GCS_BUCKET_NAME")
KOKORO_VOICE = os.environ.get("KOKORO_BACKEND_VOICE", "af_bella")
KOKORO_LANG_CODE = os.environ.get("KOKORO_LANG_CODE", "a")
AUDIOGEN_WINDOW_DAYS = int(os.environ.get("AUDIOGEN_WINDOW_DAYS", "7"))
SAMPLE_RATE = 24000


def _load_kokoro_pipeline():
    from kokoro import KPipeline

    return KPipeline(lang_code=KOKORO_LANG_CODE)


def build_unified_narration_text(article):
    """Build the exact unified spoken summary matching the frontend ChainModal subtitles & choreography."""
    title = (article.get("title") or "").strip()
    summary = (article.get("summary") or "").strip()
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", summary) if s.strip()]
    concise_summary = " ".join(sentences[:2])
    if not concise_summary:
        return title
    if title and not title.endswith((".", "!", "?")):
        title = f"{title}."
    return f"{title} {concise_summary}".strip()


def _recent_date_keys(window_days=AUDIOGEN_WINDOW_DAYS):
    """Return DD_MM_YYYY date keys for today plus the previous `window_days` days (UTC)."""
    today = datetime.now(timezone.utc).date()
    return [(today - timedelta(days=offset)).strftime("%d_%m_%Y") for offset in range(0, window_days + 1)]


def synthesize_text_to_ogg(pipeline, text, voice=KOKORO_VOICE, sample_rate=SAMPLE_RATE):
    """Synthesize a unified narration string into mono OGG/Vorbis bytes + duration_ms."""
    import soundfile as sf

    clean_text = (text or "").strip()
    if not clean_text:
        return None, 0

    parts = []
    for _, _, audio_chunk in pipeline(clean_text, voice=voice, speed=1.05):
        arr = np.asarray(audio_chunk, dtype=np.float32).reshape(-1)
        if arr.size > 0:
            parts.append(arr)

    if not parts:
        return None, 0

    full_wave = np.concatenate(parts)
    peak = float(np.max(np.abs(full_wave))) if full_wave.size else 0.0
    if peak > 0.98:
        full_wave = (full_wave / peak) * 0.96

    buf = io.BytesIO()
    sf.write(buf, full_wave, sample_rate, format="OGG", subtype="VORBIS")
    duration_ms = int(round((full_wave.size / sample_rate) * 1000.0))
    return buf.getvalue(), duration_ms


def prune_old_audio_blobs(bucket, keep_date_keys):
    """Delete GCS audio/ blobs outside the active 7-day archive window so storage never grows unbounded."""
    keep_set = set(keep_date_keys)
    deleted = 0
    for blob in bucket.list_blobs(prefix="audio/"):
        parts = blob.name.split("/")
        # Expected path: audio/{DD_MM_YYYY}/{cluster_id}_bella.ogg
        if len(parts) >= 3 and parts[1] not in keep_set:
            try:
                blob.delete()
                deleted += 1
            except Exception as exc:
                print(f"  [WARN] Could not prune old audio {blob.name}: {exc}")
    if deleted:
        print(f"Pruned {deleted} expired audio blobs outside the {AUDIOGEN_WINDOW_DAYS}-day window.")
    return deleted


def main():
    if not GCS_BUCKET:
        raise ValueError("Missing required environment variable GCS_BUCKET_NAME.")

    storage_client = storage.Client()
    firestore_client = firestore.Client()
    bucket = storage_client.bucket(GCS_BUCKET)

    date_keys = _recent_date_keys(AUDIOGEN_WINDOW_DAYS)
    print(f"Generating unified Bella audio across last {AUDIOGEN_WINDOW_DAYS} days: {date_keys} (voice={KOKORO_VOICE})")

    pipeline = _load_kokoro_pipeline()
    generated = 0

    for curr_day in date_keys:
        docs = list(firestore_client.collection("daily_news").where("date", "==", curr_day).stream())
        if not docs:
            continue
        print(f"\nDate {curr_day}: checking {len(docs)} Firestore articles...")

        for doc in docs:
            article = doc.to_dict() or {}
            cluster_id = article.get("cluster_id") or doc.id
            if article.get("narration_audio_url") and article.get("audio_era") == "v2_unified":
                continue

            narration_text = build_unified_narration_text(article)
            ogg_bytes, duration_ms = synthesize_text_to_ogg(pipeline, narration_text)
            if not ogg_bytes:
                print(f"  No audio synthesized for {cluster_id}.")
                continue

            blob_path = f"audio/{curr_day}/{cluster_id}_bella.ogg"
            blob = bucket.blob(blob_path)
            blob.cache_control = "public, max-age=604800"
            blob.upload_from_string(ogg_bytes, content_type="audio/ogg")
            audio_url = f"https://storage.googleapis.com/{GCS_BUCKET}/{blob_path}"

            doc.reference.set(
                {
                    "narration_audio_url": audio_url,
                    "narration_voice": KOKORO_VOICE,
                    "narration_duration_ms": duration_ms,
                    "narration_text": narration_text,
                    "audio_era": "v2_unified",
                },
                merge=True,
            )
            generated += 1
            print(
                f"  Uploaded {blob_path} ({len(ogg_bytes) / 1024:.1f} KB, {duration_ms / 1000:.1f}s)"
            )

    prune_old_audio_blobs(bucket, date_keys)
    print(f"\nAudiogen complete. Generated {generated} unified Bella tracks across the 7-day archive.")


if __name__ == "__main__":
    main()
