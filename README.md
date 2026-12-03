# Nyusu v2 — Autonomous Geopolitics & Finance Intelligence Platform

**Live Production Site:** [https://nyusufu.web.app](https://nyusufu.web.app)

**Nyusu** is an end-to-end AI intelligence workstation that transforms noisy daily global news into structured **Geopolitics (Red)** and **Finance (Blue)** briefings, maps live actors onto interactive geographic knowledge graphs, connects modern events to classical historical parallels via Pinecone RAG, synthesizes **Takeshi Obata**-shaded manga noir illustrations, and narrates a choreographed global **Chain of Events** across a vector Earth map.

---

## Project Vision & Full Scope

Every day, Nyusu runs a serverless 4-stage pipeline on **Google Cloud Run + Cloud Workflows** and publishes to **Firebase Firestore**, **Google Cloud Storage**, and **Firebase Hosting**:

1. **Multi-Source Free-Tier News Sweep & Semantic Clustering (`backend/ingest.py`)**
   - Pulls daily global coverage from **TheNewsAPI** (70/100 free daily requests split across politics & business), **NewsData.io** (40/200 free daily credits split across world/politics & business), and **9 unlimited zero-key RSS feeds** (BBC World, Al Jazeera, Defense One, Guardian World, CNBC Economy, CNBC Finance, ECB Press, Federal Reserve, BIS Press).
   - Deduplicates, regex pre-filters, and strictly gates every candidate into `geopolitics`, `finance`, or `reject` using **`gemini-3.5-flash-lite`**.
   - Clusters overlapping multi-source reports per domain via L2-normalized **`gemini-embedding-2`** cosine similarity (`>= 0.68`) so high-signal stories rise to the top.

2. **Two-Pass Knowledge Graph & Historical Parallel Deduction (`backend/inference.py`)**
   - **Pass 1 (`gemini-3.5-flash-lite`)**: Consolidates multi-source clusters into crisp briefings, extracts geographic Entity Knowledge Graphs (`nodes` with `id`, `label`, `country`, and `edges` with concise action verbs), and generates structured 4-beat narration metadata.
   - **Historical RAG (`Pinecone` + `gemini-embedding-001`)**: Queries the 3072-dim `sage-scrolls` vector index of classical strategy and political-economy texts (indexed via `backend/local_book_processor.py`).
   - **Pass 2 (`gemini-3.8-flash`)**: Synthesizes named `historical_parallel` deductions, matched classical quotes, strategic analyses, and safe symbolic scene prompts.

3. **Dual-Tier Takeshi Obata Visual Synthesis (`backend/imagegen.py`)**
   - **Tier 1 — Google Gemini (`gemini-3.1-flash-lite-image`)**: Generates **1 large widescreen (`16:9`) Daily Illustration centerpiece per category** (`1` Geopolitics + `1` Finance), combining the day's top stories into a single allegorical tableau via a two-layer safety-guard sanitizer (banning real political figures and violent imagery).
   - **Tier 2 — Hugging Face `Z-Image` (`Tongyi-MAI/Z-Image-Turbo` via `fal-ai`)**: Generates up to **5 individual article illustrations per day** in the same **Takeshi Obata** fine-pen ink cross-hatching and chiaroscuro shading aesthetic (crimson-red focal light for Geopolitics, cobalt-blue for Finance).

4. **Zero-API-Cost Pre-Rendered Narration (`backend/audiogen.py`)**
   - Synthesizes unified `title + summary` mono OGG/Vorbis tracks (~45–130 KB each) using open-source **Kokoro-82M (`af_bella`)** on CPU-only PyTorch across the rolling **7-day archive**, stores them in GCS, links `narration_audio_url` in Firestore, and automatically prunes audio older than 7 days to cap storage (~20 MB).

5. **Minimalistic Gothic CRT Frontend (`frontend/`)**
   - **Aesthetic**: High-contrast monochromatic obsidian/bone typography (`Grenze Gotisch`, `Cormorant Garamond`, `Crimson Pro`, `IBM Plex Mono`) with an always-on subtle CRT scanline & vignette layer and selective **Red** (Geopolitics / Light) vs. **Blue** (Finance / L) focal accents.
   - **Full-Viewport Single-Article Reader**: 3-column spread (`Text | Zoomed Regional Entity Constellation | Visual Synthesis`) that adapts automatically to **2/3 Text + 1/3 Network** when an article has no image, with a bottom visited-square progression strip, `←` / `→` keyboard navigation, 7-day Archive selector, and a **Daily Illustration** centerpiece lightbox.
   - **Choreographed Global Chain of Events (`ChainModal` + `WorldChainMap`)**:
     - Vector SVG Earth map (`world-atlas` + `topojson-client` + `d3-geo`) with country constellations, CRT glitch materialization, and outer-radius fading trajectory arcs.
     - Beat-synced camera choreography (`Subject A` zoom → `Subject B` pan/zoom → highlighted & live-typed `Action` edge → global zoom-out), decaying older steps down to `8%` ghostly phosphor traces so 30+ events never clutter the map.
     - Typewriter spoken-dialogue subtitles centered over the bottom of the map, compact `01. title` Event Sequence rail, and background next-event audio prefetching.
     - **Hybrid 2-Voice Engine**: Instant backend **`Bella (Pre-rendered)`** + fast ~25 MB client-side **`Rosie (KittenTTS 0.8 Nano)`** in a Web Worker (`onnxruntime-web` WASM), paired with a zero-slowdown **Death Note L Voice** Web Audio DSP modulator (`L Voice: On / Off`) and live oscilloscope.

---

## Improvements Made from v1 → v2

| Area | Nyusu v1 (`nyusu-app`) | Nyusu v2 (`nyusu-v2`) |
| --- | --- | --- |
| **Domains** | Single general/geopolitics stream | Dual-domain **Geopolitics (Red)** & **Finance (Blue)** with strict LLM triage & domain-tuned RAG/art |
| **News Ingestion** | TheNewsAPI (40 calls) + NewsData.io (15 calls), UTC `+24h` date bug | Fixed UTC dating, HTTP retries, maximized free caps (`70/100` + `40/200`) + **9 unlimited zero-key RSS feeds** |
| **LLM & Embeddings** | Legacy Gemini 2.5 / 3.1 Flash models | Upgraded to late-2026 free-tier models: **`gemini-3.5-flash-lite`**, **`gemini-3.8-flash`**, **`gemini-embedding-2`** + **`gemini-embedding-001`** |
| **Image Generation** | Single provider, frequent safety-filter blocks on political figures | Dual-tier **Takeshi Obata** shading: **1 Gemini (`gemini-3.1-flash-lite-image`) daily centerpiece/domain** + **5 HF `Z-Image` article frames/day** with 2-layer allegorical safety sanitization |
| **Audio & Narration** | None | Backend **Kokoro-82M (`Bella`)** OGG pre-generation + 7-day GCS pruning + client-side **KittenTTS 0.8 Nano (`Rosie`)** WASM worker + zero-slowdown **L Voice** DSP modulator |
| **Knowledge Graphs** | Static per-card D3 force hairballs (high CPU when many cards rendered) | Single focused **zoomed regional SVG map** per article + site-wide **choreographed Earth Chain of Events** with orbital constellations, live typed edges, and `8%` phosphor fade trails |
| **UI & Performance** | Multi-card grid with heavy simultaneous animations & unordered `limit(200)` Firestore scan | Full-viewport 3-col / 2-col adaptive reader, visited progression squares, indexed 7-day Firestore `where('date', 'in', ...)` queries, zero idle rAF CPU |
| **Cloud & Security** | 3 Cloud Run jobs, no `.gcloudignore`, CUDA bloat risk | 4-stage Cloud Workflow (`ingest` → `inference` → `imagegen` → `audiogen`), CPU-only PyTorch Docker, `.dockerignore`/`.gcloudignore` secret isolation, `application/wasm` Firebase headers |

---

## Repository Structure

```text
nyusu-v2/
├── backend/
│   ├── ingest.py               # Stage 1: Free APIs + 9 RSS feeds + Gemini triage & clustering
│   ├── inference.py            # Stage 2: 2-pass Graph extraction + Pinecone RAG + historical parallels
│   ├── imagegen.py             # Stage 3: Dual-tier Takeshi Obata Gemini centerpiece + HF Z-Image
│   ├── audiogen.py             # Stage 4: Kokoro-82M Bella OGG pre-gen + 7-day rolling GCS cleanup
│   ├── local_book_processor.py # Offline dual-domain classical text indexer for Pinecone
│   ├── Dockerfile              # CPU-only PyTorch + espeak-ng + libsndfile1 container
│   ├── workflow.yaml           # 4-stage Google Cloud Workflows definition
│   ├── deployment.md           # Exact GCP Cloud Run, Secret Manager & Firebase deploy commands
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── App.jsx             # Single-article 3-col/2-col reader, 7-day archive, centerpiece lightbox
    │   ├── components/
    │   │   ├── GraphVisualizer.jsx # Zoomed regional SVG map + entity constellation
    │   │   ├── WorldChainMap.jsx   # Global Earth SVG with beat-synced camera zooms & 8% fade trails
    │   │   └── ChainModal.jsx      # Choreographed CoE player, typewriter subtitles & compact rail
    │   ├── utils/
    │   │   ├── audioNarrator.js    # Hybrid Bella/Rosie engine + zero-slowdown L Voice Web Audio DSP
    │   │   ├── geoResolver.js      # Country/theater coordinate resolver
    │   │   └── ortShim.js          # Local /ort/ WASM path shim for onnxruntime-web
    │   ├── workers/
    │   │   └── kittenWorker.js     # Off-thread KittenTTS 0.8 Nano (Rosie) ONNX WASM worker
    │   └── data/demoIntel.js       # Offline dual-domain sample briefings
    ├── firebase.json           # Firebase Hosting config + immutable application/wasm headers
    ├── vite.config.js
    └── package.json
```

---

## Quick Start (Local Development)

### Frontend
```powershell
cd frontend
npm install
npx vite --port 5173
```
*(The `postinstall` script automatically copies `onnxruntime-web` `.wasm` assets into `public/ort/`.)*

### Backend & Production Deployment
See [backend/deployment.md](backend/deployment.md) for the complete GCP Secret Manager, Cloud Build, 4-stage Cloud Run Jobs, Cloud Workflows, and Firebase Hosting commands.
