# AtlasCite 版本基準

本文件列出團隊必須使用的直接依賴版本。間接依賴的完整版本分別記錄於 `pnpm-lock.yaml`、`backend/uv.lock` 與 `backend/requirements.lock`，請勿手動修改 lockfile。

## 開發工具

| 工具 | 固定／測試版本 | 用途 |
|---|---:|---|
| Python | 3.12.13 | FastAPI、Celery、RAG |
| Miniconda | 最新穩定版 | 隔離 Python 環境 |
| pip | 25.1.1 | 依 lockfile 安裝 Python 套件 |
| uv | 0.11.8 | Python 鎖版與同步 |
| Node.js | 24.15.0 | Next.js 執行環境 |
| pnpm | 11.15.0 | JavaScript 套件管理 |
| Docker Engine | 29.4.1（已測試） | 容器執行 |
| Docker Compose | 5.1.3（已測試） | 本機服務編排 |
| Task | 3.52.0（選用） | 統一開發指令 |
| Ollama | 0.32.1 | 本機模型服務 |

## 前端直接依賴

| 套件 | 版本 |
|---|---:|
| Next.js | 16.2.10 |
| React / React DOM | 19.2.7 |
| TypeScript | 6.0.3 |
| ESLint | 9.39.5 |
| Prettier | 3.9.5 |
| TanStack Query | 5.101.2 |
| Supabase JS / SSR | 2.110.7 / 0.12.3 |
| Zod | 4.4.3 |
| React Hook Form | 7.82.0 |
| PDF.js | 6.1.200 |
| Vitest | 4.1.10 |
| Testing Library React | 16.3.2 |
| MSW | 2.15.0 |
| Playwright | 1.61.1 |

精確且完整的清單以 `frontend/package.json` 與根目錄 `pnpm-lock.yaml` 為準。

## 後端直接依賴

後端版本集中在 `backend/pyproject.toml`，包含 FastAPI 0.139.2、SQLAlchemy 2.0.51、Celery 5.6.3、LangChain 1.3.14、LangGraph 1.2.9、PyMuPDF、pgvector、OpenTelemetry、Prometheus、Ruff、mypy 與 pytest 等。

特別注意：Python Redis client 固定為 6.4.0。這不是 Redis Server 的版本；它是為了滿足 Celery/Kombu 目前的 `<6.5` 相容性限制。Redis Server 容器仍使用 8.0.1。

## 容器與模型

容器 image tag 全部固定在 `compose.yaml`：PostgreSQL/pgvector、Redis、MinIO 與 MinIO Client。模型使用相同的共同基準：

- 生成模型：`qwen3:8b`
- Embedding：`bge-m3`
- 兩位開發者皆以 8 GB VRAM 為最低共同規格；RTX 4060 與 RTX 4070 使用同一組模型與設定。

## 更新規則

1. 在獨立 branch 修改 manifest。
2. 前端執行 `corepack pnpm install` 更新 lockfile。
3. 後端執行 `uv lock`，再匯出 `backend/requirements.lock`。
4. 跑完格式、lint、typecheck、測試與 build。
5. PR 必須說明升級原因、breaking changes 與 rollback 方法。
