# AtlasCite

AtlasCite 是以 Python、FastAPI 與 Next.js 打造的全端 AI 論文研究助手。目標是將本機 PDF 轉成可追溯頁碼的知識庫，提供 RAG 問答、引用定位、arXiv 搜尋與受控 Agent 工作流程。

目前 repository 是「第 1 週開發骨架」：已建立可重現的前後端環境、基礎 health API、Celery worker、PostgreSQL/pgvector、Redis、MinIO、測試工具與 CI。完整產品功能會依 [V1 規格](docs/V1_REQUIREMENTS.md) 逐步加入。

## Repository 結構

```text
AtlasCite/
├─ frontend/                  # Next.js App Router
├─ backend/                   # FastAPI 與 Celery 共用 Python package
├─ infra/
│  ├─ compose/               # Compose 補充設定與說明
│  ├─ kubernetes/            # 第 8 週 k3d/Kubernetes
│  ├─ observability/         # Grafana、Loki、Tempo 等設定
│  └─ scripts/               # 維運腳本
├─ evals/                    # RAG 評估資料集與 regression suite
├─ e2e/                      # 跨服務測試資料
├─ docs/                     # 規格、資料庫設計、ADR 與安全文件
├─ .github/workflows/        # GitHub Actions
├─ compose.yaml
├─ environment.yml           # Conda 開發環境
├─ Taskfile.yml
└─ README.md
```

## 硬體與共同基準

兩位開發者分別使用 RTX 4060 與 RTX 4070。為避免「我的電腦可以、你的不行」，專案以兩台都能承受的共同規格設計：

- Windows 11、目前仍受 NVIDIA 支援的顯示卡驅動。
- 8 GB VRAM 為開發最低共同基準。
- Ollama 模型固定為 `qwen3:8b` 與 `bge-m3`。
- 資料庫、Redis、MinIO 由 Docker 執行；模型由 Windows 主機上的 Ollama 執行。
- Python 必須進入名為 `atlascite` 的 Conda environment，不能裝到 base 或其他專案環境。

不需要為 4060 與 4070 維護兩套 dependencies。若之後模型超出 8 GB，應先調整量化或 context，而不是只讓其中一台能執行。

## 固定版本

| 工具 | 版本 |
|---|---:|
| Python | 3.12.13 |
| uv | 0.11.8 |
| Node.js | 24.15.0 |
| pnpm | 11.15.0 |
| Ollama | 0.32.1 |
| Task（選用） | 3.52.0 |
| Docker Engine（已測試） | 29.4.1 |
| Docker Compose（已測試） | 5.1.3 |

所有直接套件、容器與模型版本見 [dependencies](docs/DEPENDENCIES.md)。完整間接依賴由 lockfile 管理。

## 第一次安裝（Windows PowerShell）

以下每一步只要在新電腦做一次。指令請在 PowerShell 執行；一行成功後再執行下一行。

### 1. 安裝必要程式

先安裝：

1. Git for Windows。
2. GitHub CLI (`gh`)。
3. Miniconda。
4. Node.js 24.15.0；建議用 nvm-windows 管理版本。
5. Docker Desktop，安裝時使用 WSL 2 backend。
6. Ollama 0.32.1。
7. NVIDIA 驅動。

安裝後關閉並重新開啟 PowerShell，逐一確認：

```powershell
git --version
gh --version
conda --version
node --version
corepack --version
docker --version
docker compose version
ollama --version
nvidia-smi
```

`node --version` 必須顯示 `v24.15.0`。如果 `conda` 找不到，從開始選單開啟 **Anaconda Prompt**，執行 `conda init powershell`，再重開 PowerShell。

### 2. 登入 GitHub 並下載專案

```powershell
gh auth login
gh auth status
git clone https://github.com/AtlasCite/AtlasCite.git
cd AtlasCite
```

`gh auth login` 請選 GitHub.com、HTTPS、Login with a web browser。若裝置碼沒有自動顯示，重開 PowerShell 後再試；登入資料會由 Windows Git Credential Manager 安全保存，不要把 token 寫進 repository。

### 3. 建立獨立 Conda environment

```powershell
conda env create -f environment.yml
conda activate atlascite
python --version
uv --version
```

預期看到 Python 3.12.13 與 uv 0.11.8。之後每次開新 PowerShell 都必須先執行：

```powershell
conda activate atlascite
```

如果 `atlascite` 已存在，請更新而非重建：

```powershell
conda env update -n atlascite -f environment.yml --prune
conda activate atlascite
```

### 4. 啟用正確的 pnpm

```powershell
corepack enable
corepack prepare pnpm@11.15.0 --activate
corepack pnpm --version
```

必須輸出 `11.15.0`。本專案文件一律寫 `corepack pnpm`，避免 Windows PATH 裡殘留的舊版 global pnpm 被誤用。

### 5. 安裝前端與後端套件

先確認提示字元前面有 `(atlascite)`，然後在 repository 根目錄執行：

```powershell
corepack pnpm install --frozen-lockfile
$pythonPath = python -c "import sys; print(sys.executable)"
uv pip sync --python $pythonPath backend/requirements.lock
```

第二個指令會把 Python packages 同步到目前的 Conda environment，不會建立或污染其他專案。不要在 base environment 執行。

若已安裝 Task，也可用以下指令完成相同工作：

```powershell
task setup
```

### 6. 建立本機環境變數

```powershell
Copy-Item .env.example .env
notepad .env
```

`.env` 已被 Git 忽略，絕對不能 commit。開發初期可保留範例值，但多人共享、對外開放或部署前，必須更換資料庫、MinIO 與應用程式密鑰。Supabase 相關欄位在服務建立後再填入。

### 7. 下載本機 AI 模型

確認 Ollama Windows 應用程式正在執行：

```powershell
ollama pull qwen3:8b
ollama pull bge-m3
ollama list
```

第一次下載會花時間與網路流量。兩台電腦都必須使用相同 model tag，才有可比較的結果。

### 8. 啟動基礎服務

先開啟 Docker Desktop，等左下角顯示 Engine running，再執行：

```powershell
docker compose up -d postgres redis minio minio-init
docker compose ps
```

預期 PostgreSQL、Redis、MinIO 為 running/healthy，而 `minio-init` 成功結束。預設服務：

| 服務 | 位址 |
|---|---|
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |
| MinIO API | `http://localhost:9000` |
| MinIO Console | `http://localhost:9001` |
| Ollama | `http://localhost:11434` |

## 啟動開發模式

請開三個 PowerShell 視窗，而且每個視窗都先進入 repository 並啟用 Conda。

視窗 1 — FastAPI：

```powershell
cd path\to\AtlasCite
conda activate atlascite
cd backend
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

視窗 2 — Celery worker：

```powershell
cd path\to\AtlasCite
conda activate atlascite
cd backend
celery -A app.worker.celery_app worker --loglevel=INFO --pool=solo
```

Windows 本機 worker 使用 `--pool=solo`；部署到 Linux 容器時再使用適合的並行設定。

視窗 3 — Next.js：

```powershell
cd path\to\AtlasCite
conda activate atlascite
corepack pnpm dev
```

開啟：

- 網站：`http://localhost:3000`
- FastAPI Swagger：`http://localhost:8000/docs`
- Health check：`http://localhost:8000/health`

也可以用 `task dev:infra`、`task dev:backend`、`task dev:worker`、`task dev:frontend` 取代上述長指令。

## 每天開始與結束

每天開始：

```powershell
cd path\to\AtlasCite
git pull
conda activate atlascite
docker compose up -d postgres redis minio minio-init
corepack pnpm dev
```

另外開視窗啟動 FastAPI 與 Celery。每天結束時：

```powershell
docker compose down
```

這不會刪除資料。只有明確想清空本機資料庫與 object storage 時才使用 `docker compose down -v`；該指令會刪除 volumes，無法復原。

## 品質檢查

提交前至少執行：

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

若有 Task：

```powershell
task check
```

目前測試分工：Vitest/Testing Library 測前端 component，pytest 測後端，Playwright 測核心瀏覽器流程，MSW mock HTTP；後續 RAG regression suite 放在 `evals/`。

## Git 協作方式

不要直接在 `main` 開發：

```powershell
git switch main
git pull
git switch -c feat/簡短英文功能名稱
```

完成並通過檢查後：

```powershell
git status
git add <你確定要提交的檔案>
git commit -m "feat: describe the change"
git push -u origin feat/簡短英文功能名稱
gh pr create --draft
```

不要 commit `.env`、密碼、access token、模型檔、PDF 原始資料、Node modules 或 Conda environment。

## 常見問題

### `conda` 不是可辨識的命令

從開始選單開啟 Anaconda Prompt，執行 `conda init powershell`，關閉所有 PowerShell 再重開。

### pnpm 顯示 9.x 或其他錯誤版本

不要直接使用 `pnpm`。執行：

```powershell
corepack prepare pnpm@11.15.0 --activate
corepack pnpm --version
```

### Docker 無法連線或 pipe 錯誤

先手動開啟 Docker Desktop，等 Engine running。確認已啟用 WSL 2，然後執行 `docker info`。

### Port 已被占用

```powershell
Get-NetTCPConnection -LocalPort 3000,5432,6379,8000,9000,9001,11434 -ErrorAction SilentlyContinue
```

先找出並停止你自己啟動的舊服務，不要隨意終止不認識的系統程序。

### Ollama 很慢或沒有使用 GPU

先執行 `nvidia-smi` 確認驅動看得到 GPU，再查看 Ollama logs。4060/4070 均使用相同的 8 GB VRAM 基準；同時執行其他 GPU 程式可能造成模型切到 RAM。

### Container 找不到 Ollama

容器內不能用 `localhost` 指向 Windows 主機；`compose.yaml` 使用 `http://host.docker.internal:11434`。本機直接跑 FastAPI 時則使用 `http://localhost:11434`。

### 想確認自己真的在獨立環境

```powershell
conda info --envs
python -c "import sys; print(sys.executable)"
```

路徑應包含 `envs\atlascite`。若顯示 `base`，請停止安裝並執行 `conda activate atlascite`。

## 專案文件

- [8 週開發計畫](docs/PLAN.md)
- [V1 功能、安全與測試需求](docs/V1_REQUIREMENTS.md)
- [資料庫與 ER Model](docs/DATABASE_DESIGN.md)
- [依賴與版本基準](docs/DEPENDENCIES.md)
- [Architecture Decision Records](docs/adr/README.md)

遇到 README 沒寫到的設定問題，請在 GitHub Issue 記錄作業系統、完整錯誤訊息、執行過的指令，以及 `git rev-parse --short HEAD`；不要貼 `.env` 或任何 token。
