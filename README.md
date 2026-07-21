# AtlasCite 安裝與執行

AtlasCite 的建議開發方式是完整 Docker 環境。主機只需要 Git、Docker Desktop（Windows/macOS）或 Docker Engine（Linux），以及 Docker Compose v2；不需要預先安裝 Python、Conda、uv、Node.js、pnpm、PostgreSQL、Redis 或 MinIO。

```bash
git clone https://github.com/AtlasCite/AtlasCite.git
cd AtlasCite
cp .env.example .env
docker compose -f compose.yaml -f compose.dev.yaml up --build
```

Windows PowerShell 請以 `Copy-Item .env.example .env` 取代 `cp`。

## 1. Prerequisites

- Git
- Docker Desktop 或 Docker Engine
- Docker Compose v2
- 首次拉取 images、套件與 Ollama models 所需的網路及磁碟空間

```bash
git --version
docker --version
docker compose version
```

固定 runtime 版本為 Python 3.12.13、uv 0.11.8、Node.js 24.15.0、pnpm 11.15.0、Next.js 16.2.10、PostgreSQL 17 + pgvector 0.8.1、Redis 8.0.1、Ollama 0.32.1、Celery 5.6.3 與 FastAPI 0.139.2。

`.env.example` 僅供本機開發。`.env` 已由 Git 與 Docker build context 排除；production 請使用 secret manager 或部署平台的 secrets，不要沿用範例密碼。

## 2. Full Docker development

```bash
cp .env.example .env
docker compose -f compose.yaml -f compose.dev.yaml up --build
```

此模式執行 `next dev`、`uvicorn --reload`，並將 source bind mount 至 container。Linux container 的 `node_modules` 與 `.venv` 存於 named volumes，不會被 Windows/macOS host 的 dependency directory 覆蓋。

不需要 hot reload 時，也可使用共同的 production targets 啟動完整 stack：

```bash
docker compose up --build
```

## 3. Docker Compose Watch

Compose Watch 可同步 source，並在 dependency manifests 改變時 rebuild：

```bash
docker compose -f compose.yaml -f compose.dev.yaml watch
```

`package.json`、`frontend/package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`backend/pyproject.toml` 與 `backend/uv.lock` 會觸發 rebuild。不使用 Watch 時，第 2 節的 bind mounts 仍提供 hot reload fallback。

Docker Desktop 在 Windows/macOS 上的 bind-mount 檔案事件與大量小檔案 I/O 可能比原生 Linux 慢；`WATCHPACK_POLLING=true` 提升可靠性但會增加 CPU 使用量，可在 `.env` 覆寫。

## 4. Production-like mode

```bash
docker compose -f compose.yaml -f compose.prod.yaml up --build -d
docker compose -f compose.yaml -f compose.prod.yaml ps
```

此模式沒有 source bind mounts，frontend 使用 Next.js standalone runner，backend 排除 dev 與 eval dependency groups，Celery 使用 Linux container 的 prefork pool。可用 `CELERY_CONCURRENCY` 調整 worker concurrency（預設 2）。PostgreSQL 與 Redis 不暴露 host ports；MinIO API/Console 因本機驗證需求保留。

這是本機 production-like 驗證，不是完整 production 部署方案。

## 5. Ollama CPU container mode（預設）

`ollama` 與 `ollama-init` 預設使用 `ollama/ollama:0.32.1`。models 存在 `ollama-data` named volume，不會寫進 repository 或 image。首次啟動會下載 `qwen3:8b` 與 `bge-m3`，下載量大且純 CPU inference 較慢；後續啟動會重用已存在 models。

初始化失敗可重試：

```bash
docker compose run --rm ollama-init
```

查看下載狀態：

```bash
docker compose logs -f ollama-init
docker compose exec ollama ollama list
```

## 6. Windows host Ollama GPU mode

先在 Windows host 啟動 Ollama 0.32.1 並下載 models：

```powershell
ollama pull qwen3:8b
ollama pull bge-m3
$env:OLLAMA_BASE_URL="http://host.docker.internal:11434"
docker compose -f compose.yaml -f compose.dev.yaml up --build --scale ollama=0 --scale ollama-init=0
```

Compose 內的 backend/worker 會使用 host URL，且不啟動 CPU Ollama containers。Docker Desktop 原生提供 `host.docker.internal`。

Linux host 使用 host Ollama 時，將 `OLLAMA_BASE_URL` 設為 host 可達位址；若使用 `host.docker.internal`，需在 Docker/Compose 環境明確配置 `host-gateway`。本專案未強制 NVIDIA Container Toolkit，也不假設所有 Linux 主機有 NVIDIA GPU。

## 7. Native development without Docker

只有選擇原生開發才需要 Python/Conda、uv、Node.js 與 pnpm。基礎服務仍可用 Docker：

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres redis minio minio-init ollama ollama-init
```

Backend（已建立並啟用符合 `environment.yml` 的環境）：

```bash
cd backend
uv sync --frozen
uvicorn app.main:app --reload --port 8080
```

Worker（Windows 原生執行才使用 `solo`）：

```bash
cd backend
celery -A app.worker.celery_app worker --loglevel=INFO --pool=solo
```

Frontend：

```bash
corepack enable
corepack prepare pnpm@11.15.0 --activate
pnpm install --frozen-lockfile
pnpm dev
```

原生 backend 連線 container 基礎服務時，需把 `.env` 中 service DNS（例如 `postgres`、`redis`、`minio`）改為 host 可達的 `localhost` ports。

## 8. Service URLs

- Frontend：<http://localhost:3000>
- Backend API：<http://localhost:8080>
- Swagger：<http://localhost:8080/docs>
- Health check：<http://localhost:8080/health/live>
- MinIO API：<http://localhost:9000>
- MinIO Console：<http://localhost:9001>

## 9. Logs and checks

```bash
docker compose logs -f frontend
docker compose logs -f backend
docker compose logs -f worker
docker compose -f compose.yaml -f compose.dev.yaml exec backend pytest
docker compose -f compose.yaml -f compose.dev.yaml exec backend ruff check app tests
docker compose -f compose.yaml -f compose.dev.yaml exec frontend pnpm lint
docker compose down
```

## 10. Database migrations

目前 repository 雖包含 Alembic dependency，但尚無 `alembic.ini`、migration environment 或 version files，因此 Compose 不執行不存在的 migration command。建立正式 migrations 後，應加入可重複執行的 `alembic upgrade head` one-shot service，並讓 backend/worker 等待其成功。

目前 health readiness endpoint 只確認 API process，尚未探測 database、MinIO 或 Ollama；Compose 啟動順序會等待 PostgreSQL、Redis 及 MinIO bucket initialization。

## 11. Resetting local data

停止 containers：

```bash
docker compose down
```

刪除所有本機資料：

```bash
docker compose down -v --remove-orphans
```

警告：`down -v` 會永久刪除此 Compose project 的 PostgreSQL、Redis、MinIO、Ollama models，以及 development dependency volumes。下次啟動必須重新下載 models 與初始化資料。

## 12. Troubleshooting

先驗證 merge 後設定：

```bash
docker compose config --quiet
docker compose -f compose.yaml -f compose.dev.yaml config --quiet
docker compose -f compose.yaml -f compose.prod.yaml config --quiet
```

查看狀態與最近 logs：

```bash
docker compose ps -a
docker compose logs --tail=200 backend worker minio minio-init ollama ollama-init
```

- Port 被占用：修改 `.env` 的 `FRONTEND_PORT`、`API_PORT`、`MINIO_API_PORT` 或 `MINIO_CONSOLE_PORT`。
- Ollama model 下載失敗：確認磁碟/網路後重跑 `docker compose run --rm ollama-init`。
- Windows hot reload 沒反應：保留 `WATCHPACK_POLLING=true`，或改用 `docker compose ... watch`。
- Dependency manifest 已改變：重新執行 `docker compose -f compose.yaml -f compose.dev.yaml up --build`。
