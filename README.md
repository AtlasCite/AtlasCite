# AtlasCite 安裝與執行

## 固定版本

| 項目 | 版本 |
|---|---:|
| Python | 3.12.13 |
| pip | 25.1.1 |
| uv | 0.11.8 |
| Node.js | 24.15.0 |
| pnpm | 11.15.0 |
| Ollama | 0.32.1 |

Python 開發用的直接套件與版本全部明列在 `environment.yml`，完整間接依賴由 `backend/uv.lock` 與 `backend/requirements.lock` 固定。前端完整依賴由 `package.json` 與 `pnpm-lock.yaml` 固定，Docker 服務版本由 `compose.yaml` 固定。

## 1. 安裝必要程式

Windows 需先安裝：

- Git
- GitHub CLI
- Miniconda
- Node.js 24.15.0
- Docker Desktop（使用 WSL 2）
- Ollama 0.32.1
- NVIDIA Driver

重新開啟 PowerShell，確認：

```powershell
git --version
gh --version
conda --version
node --version
docker --version
docker compose version
ollama --version
nvidia-smi
```

`node --version` 必須是 `v24.15.0`。

## 2. Clone 專案

```powershell
gh auth login
git clone https://github.com/AtlasCite/AtlasCite.git
cd AtlasCite
```

## 3. 建立完整 Conda 環境

第一次安裝：

```powershell
conda env create -f environment.yml
conda activate atlascite
```

已經有環境時：

```powershell
conda env update -n atlascite -f environment.yml --prune
conda activate atlascite
```

確認版本與環境位置：

```powershell
python --version
pip --version
uv --version
python -c "import sys; print(sys.executable)"
```

Python 路徑必須包含 `envs\atlascite`。`environment.yml` 會安裝 backend runtime、開發、測試與 RAG evaluation 的完整 Python dependencies。

## 4. 安裝前端套件

```powershell
corepack enable
corepack prepare pnpm@11.15.0 --activate
corepack pnpm --version
corepack pnpm install --frozen-lockfile
```

pnpm 必須是 `11.15.0`。

## 5. 建立環境變數

```powershell
Copy-Item .env.example .env
```

本機開發可先使用預設值。`.env` 不可 commit。

## 6. 安裝模型

開啟 Ollama 後執行：

```powershell
ollama pull qwen3:8b
ollama pull bge-m3
ollama list
```

RTX 4060 與 RTX 4070 都使用這兩個相同 model tag。

## 7. 用 Docker 啟動整個專案

先開啟 Docker Desktop，等待 Engine running：

```powershell
docker compose build
docker compose up -d
docker compose ps
```

服務位置：

- Frontend：<http://localhost:3000>
- Backend API：<http://localhost:8080>
- Swagger：<http://localhost:8080/docs>
- Health check：<http://localhost:8080/health/live>
- MinIO Console：<http://localhost:9001>

查看 logs：

```powershell
docker compose logs -f
```

停止專案：

```powershell
docker compose down
```

## 8. 不使用 Docker 執行開發服務

先啟動基礎服務：

```powershell
docker compose up -d postgres redis minio minio-init
```

PowerShell 1：

```powershell
conda activate atlascite
cd backend
uvicorn app.main:app --reload --port 8080
```

PowerShell 2：

```powershell
conda activate atlascite
cd backend
celery -A app.worker.celery_app worker --loglevel=INFO --pool=solo
```

PowerShell 3：

```powershell
conda activate atlascite
corepack pnpm dev
```

## 9. 提交前檢查

```powershell
conda activate atlascite
corepack pnpm format:check
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
ruff format --check backend/app backend/tests
ruff check backend/app backend/tests
mypy --config-file backend/pyproject.toml backend/app
pytest -c backend/pyproject.toml backend/tests
docker compose config --quiet
```

## 常見錯誤

`conda` 找不到：

```powershell
conda init powershell
```

重新開啟 PowerShell。

pnpm 版本錯誤：

```powershell
corepack prepare pnpm@11.15.0 --activate
corepack pnpm --version
```

Docker 無法連線：開啟 Docker Desktop，等待 Engine running 後執行 `docker info`。
