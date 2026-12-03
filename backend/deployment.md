# Nyusu v2 — Production Build & Redeployment Guide

- **GCP / Firebase Project ID**: `nyusufu`
- **GCS Public Media Bucket**: `news-platform`
- **Pinecone RAG Index**: `sage-scrolls` (3072-dim `gemini-embedding-001`)
- **Cloud Run Region**: `us-central1`

---

## 1. Verify Secrets in Google Secret Manager

Ensure the following secrets exist in project `nyusufu` (and that the default Compute Engine service account has `roles/secretmanager.secretAccessor`):
- `thenewsapi-secret` (`THENEWSAPI_API_KEY`)
- `newsdata-secret` (`NEWSDATA_API_KEY`)
- `gemini-secret` (`GOOGLE_API_KEY`)
- `pinecone-secret` (`PINECONE_API_KEY`)
- `hf-token-secret` (`HF_TOKEN`)

To create or update a secret in PowerShell without trailing newlines:
```powershell
Set-Content -Path .\temp.txt -Value "YOUR_SECRET_VALUE" -NoNewline
gcloud secrets versions add hf-token-secret --data-file=.\temp.txt --project=nyusufu
Remove-Item .\temp.txt
```

---

## 2. Build & Push the Unified Backend Image (`nyusu-v2/backend/`)

`.gcloudignore` and `.dockerignore` automatically exclude `.env` so local secrets are never uploaded.

```powershell
cd c:\Users\tima-\Desktop\Antigravity\nyusu\nyusu-v2\backend

gcloud builds submit `
  --project=nyusufu `
  --tag us-central1-docker.pkg.dev/nyusufu/news-repo/news-pipeline:latest
```

---

## 3. Update / Create the 4 Cloud Run Jobs

```powershell
$PROJECT = "nyusufu"
$IMG = "us-central1-docker.pkg.dev/$PROJECT/news-repo/news-pipeline:latest"

# Stage 1: Ingestion (TheNewsAPI + NewsData.io + 9 RSS Feeds + Gemini 3.5 Flash-Lite Triage)
gcloud run jobs update news-ingestion-job `
  --project=$PROJECT --region=us-central1 --image=$IMG `
  --command python --args ingest.py `
  --tasks 1 --memory 2Gi --cpu 1 `
  --set-env-vars="GCS_BUCKET_NAME=news-platform,TRIAGE_MODEL=gemini-3.5-flash-lite,CLUSTER_EMBEDDING_MODEL=gemini-embedding-2" `
  --set-secrets="THENEWSAPI_API_KEY=thenewsapi-secret:latest,NEWSDATA_API_KEY=newsdata-secret:latest,GOOGLE_API_KEY=gemini-secret:latest"

# Stage 2: RAG + Two-Pass Inference (Gemini 3.5 Flash-Lite + Gemini 3.8 Flash + Pinecone)
gcloud run jobs update news-inference-job `
  --project=$PROJECT --region=us-central1 --image=$IMG `
  --command python --args inference.py `
  --tasks 1 --memory 4Gi --cpu 2 `
  --set-env-vars="GCS_BUCKET_NAME=news-platform,PINECONE_INDEX_NAME=sage-scrolls,PINECONE_EMBEDDING_MODEL=gemini-embedding-001,EXTRACT_MODEL=gemini-3.5-flash-lite,REASONING_MODEL=gemini-3.8-flash" `
  --set-secrets="GOOGLE_API_KEY=gemini-secret:latest,PINECONE_API_KEY=pinecone-secret:latest"

# Stage 3: Dual-Tier Takeshi Obata ImageGen (1 Gemini Centerpiece/Domain + 5 HF Z-Image/Day)
gcloud run jobs update news-image-gen-job `
  --project=$PROJECT --region=us-central1 --image=$IMG `
  --command python --args imagegen.py `
  --tasks 1 --memory 2Gi --cpu 1 `
  --set-env-vars="GCS_BUCKET_NAME=news-platform,IMAGE_MODEL=gemini-3.1-flash-lite-image,EXTRACT_MODEL=gemini-3.5-flash-lite,HF_IMAGE_MODEL=Tongyi-MAI/Z-Image-Turbo,HF_IMAGE_PROVIDER=fal-ai,MAX_HF_ARTICLE_IMAGES=5" `
  --set-secrets="GOOGLE_API_KEY=gemini-secret:latest,HF_TOKEN=hf-token-secret:latest"

# Stage 4: Pre-Generated Bella Audio (Kokoro-82M OGG + 7-Day Rolling GCS Cleanup)
# Use `create` the first time, and `update` on subsequent deployments:
gcloud run jobs create news-audio-gen-job `
  --project=$PROJECT --region=us-central1 --image=$IMG `
  --command python --args audiogen.py `
  --tasks 1 --memory 4Gi --cpu 2 --task-timeout 1800s `
  --set-env-vars="GCS_BUCKET_NAME=news-platform,KOKORO_BACKEND_VOICE=af_bella,AUDIOGEN_WINDOW_DAYS=7"
```

---

## 4. Deploy Cloud Workflows (`workflow.yaml`)

```powershell
gcloud workflows deploy news-pipeline-workflow `
  --project=nyusufu `
  --location=us-central1 `
  --source=workflow.yaml
```

---

## 5. Build & Deploy Frontend (`nyusu-v2/frontend/`)

```powershell
cd c:\Users\tima-\Desktop\Antigravity\nyusu\nyusu-v2\frontend

npm run lint
npm run build
firebase deploy --only hosting --project nyusufu
```
