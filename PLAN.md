# AI Research Workspace：6–8 週作品計畫

## Summary

打造一個中文介面的多使用者 AI 論文研究工作台：

1. 建立研究專案並上傳文字型學術 PDF。
2. 搜尋 arXiv，預覽後選擇論文匯入。
3. 針對單篇或多篇論文進行帶引用的問答。
4. 點擊引用可查看原文片段與 PDF 頁碼。
5. 將回答保存為研究筆記，並產生多論文比較報告。
6. 證據不足時明確拒答，建議使用者搜尋更多 arXiv 文獻。

產品定位以 AI/RAG 為主角，搭配完整的前後端、非同步任務、身分驗證、評估與部署工程，兼顧 AI、後端與全棧職缺。

## Architecture and Key Changes

### 技術架構

- Monorepo：
  - `web`：Next.js、TypeScript、中文 UI、Supabase Auth、PDF viewer。
  - `backend`：FastAPI、LangChain、LangGraph、SQLAlchemy、Alembic。
  - `worker`：Celery，與 FastAPI 共用 Python domain/service code。
  - `infra`：Docker Compose、k3d/Kubernetes manifests、CI 與監控設定。
- PostgreSQL + pgvector：
  - 儲存專案、文件 metadata、chunks、向量、全文索引、對話、引用、筆記和報告。
- Redis：
  - Celery broker、任務狀態與短期事件。
- S3-compatible storage：
  - 本機使用 MinIO；短期雲端展示換成 S3 相容服務。
- 模型：
  - 本機 chat 預設 `qwen3:8b` Q4。
  - embedding 預設 `bge-m3`，1024 維 multilingual vectors。
  - hybrid search 階段加入 `bge-reranker-v2-m3`。
  - 模型 provider、名稱、URL 與限制全部由環境設定控制。
- Supabase 只負責身分驗證；FastAPI 透過 JWKS 驗證 JWT，並以 token 的 `sub` 作為使用者識別。[Supabase JWT](https://supabase.com/docs/guides/auth/jwts)

### 核心資料與權限

- `projects`：每個研究主題的隔離邊界。
- `documents`、`document_chunks`：來源、頁碼、文字區塊、處理狀態與 embedding。
- `conversations`、`messages`、`citations`：問答紀錄與答案證據。
- `notes`、`comparison_reports`：保存的研究成果。
- `jobs`：ingestion、arXiv import、report generation 的進度、重試與錯誤。
- 每個受保護 API 都由後端驗證 `project.owner_id == current_user`；不得只依賴前端隱藏資料。
- 第一版每個專案只有一位 owner，不加入分享、團隊角色與付費配額。

### RAG 與 Agent 流程

- PDF ingestion：
  - 驗證檔案類型、大小與重複內容。
  - 原始檔存入 MinIO。
  - Celery 執行下載/解析、段落與標題感知切塊、embedding、索引建立。
  - 保留 `document_id`、頁碼、段落位置與原文片段。
  - 第一階段保留可抽取的 Unicode/LaTeX 公式文字、頁碼與版面位置，但不保證公式語意、符號關係或跨行推導能被正確解析。
  - 無法可靠解析的公式仍透過引用定位至原始 PDF 頁面，回答不得聲稱已理解未被抽取的公式內容。
  - 任務可重試；失敗時顯示明確階段與錯誤，不留下可查詢的半完成文件。
- Retrieval：
  - 第一版先實作 pgvector dense retrieval。
  - 第二階段加入 PostgreSQL full-text search，以 RRF 合併結果，再對 Top-N rerank；這也是 pgvector 與 BGE 建議的組合。[pgvector hybrid search](https://github.com/pgvector/pgvector) [BGE-M3](https://huggingface.co/BAAI/bge-m3)
- 問答：
  - 近期對話只用於將追問改寫成獨立 query。
  - 每一題仍重新檢索，不把無來源的聊天記憶當成論文證據。
  - SSE 串流答案、引用與完成/錯誤事件。
  - 引用包含文件、頁碼、chunk ID、原文片段，可定位到 PDF viewer。
  - 證據不足時拒答並提供 arXiv 搜尋入口。
- LangGraph：
  - 使用有限狀態圖實作 query classification、local retrieval、evidence check、answer/report generation 與 arXiv 建議。
  - arXiv 搜尋只回傳候選文獻；必須由使用者確認後才下載全文與建立索引。
  - 設定工具白名單、最大步數、timeout 和結構化輸出，不使用無限自由循環。
  - LangGraph 負責受控 workflow 與 persistence；LangChain 負責 model、retriever、prompt 和 tools。[LangGraph overview](https://langchain-ai.github.io/langgraph/index.html)

### 第二階段：圖表與公式理解

- 圖片：擷取 figure、caption、頁碼與 bounding box，加入視覺模型理解架構圖、流程圖與實驗曲線。
- 表格：將可解析表格保存為結構化 rows/columns，同時保留原始表格截圖，讓使用者能核對數值與合併儲存格。
- 數學公式：加入公式辨識與版面感知解析，將公式保存為 LaTeX/MathML、上下文、頁碼與 bounding box；支援公式搜尋、符號解釋與推導摘要。
- 多模態回答必須同時引用原始 PDF 頁面或區域；解析信心不足時顯示警告，不把 OCR/公式辨識結果當成絕對正確。
- 第二階段需另外建立圖表、表格與公式評估集，不混入第一階段純文字 RAG 的品質指標。

### Public Interfaces

- Project/document API：
  - 建立、查詢、更新與刪除研究專案。
  - 上傳 PDF、查看處理狀態、重試失敗任務、刪除文件與相關 chunks。
  - 搜尋 arXiv、預覽 metadata、確認匯入。
- Research API：
  - 建立 conversation。
  - 以 SSE 提交問題並接收 token、citation、tool event、done/error。
  - 將指定回答保存為 note。
  - 選取文件並建立固定模板的 comparison report；由背景任務執行並查詢狀態。
- Provider interfaces：
  - `ChatModelProvider`
  - `EmbeddingProvider`
  - `Reranker`
  - `ObjectStorage`
  - 本地與雲端實作必須共用相同 domain interface。

## Security Requirements for V1

第一版安全原則：不信任前端、不信任上傳的 PDF、不信任外部文獻內容、不信任 LLM 輸出，也不讓 Agent 自己成為授權邊界。

### Authentication and Authorization

- FastAPI 必須驗證 JWT signature、固定允許的 algorithm，以及 `iss`、`aud`、`exp`、`nbf`、`sub` claims；過期或格式錯誤的 token 一律拒絕。
- 除健康檢查等明確公開資源外，API 採 deny-by-default；每個 endpoint 都由後端執行 authentication 與 authorization。
- 每次 project、document、conversation、citation、note、report、job 與 PDF 存取都驗證 `owner_id == current_user`，不能只確認使用者已登入。
- Tool、Celery task 與 repository 不接受前端或 LLM 自行指定的 `user_id`；身分由已驗證的 server context 注入，worker 執行時重新驗證 ownership 和資源狀態。
- 前端隱藏按鈕不視為權限控制；所有 read/write/delete/download/stream 操作都必須有跨使用者隔離測試。
- Access token 採短效期；token 不寫入 URL、application logs、traces 或錯誤訊息。

### PDF Upload and Object Storage

- 僅允許 `.pdf` allowlist，同時驗證副檔名、MIME、magic bytes/file signature，不信任瀏覽器提供的 Content-Type。
- 限制單檔大小、最大頁數、每位使用者總容量、同時 ingestion 數與每日匯入量；超限回傳明確錯誤。
- Object key 由後端生成 UUID，不使用原始檔名作為路徑；原始檔名只作顯示並經過正規化與長度限制。
- PDF 儲存在 private bucket；下載前重新驗證 ownership，並只發出短效 signed URL。
- PDF parsing 在獨立 worker/container 執行，設定 CPU、memory、頁數、處理時間與重試上限；parser 不需要時不得存取外部網路。
- 解析失敗或被判定不合法的文件不得進入可檢索狀態，並清除未完成的 chunks/embeddings；原始檔依失敗保留政策刪除或隔離。

### LLM, Agent, and Prompt-Injection Controls

- 使用者問題、PDF、arXiv metadata/abstract、retrieved chunks 與 tool outputs 全部視為不可信 data，與 system/developer instructions 明確分隔。
- Agent 只提供最小權限的具名工具，不提供 shell、任意 SQL、任意程式碼執行或任意 URL fetch。
- 所有 retrieval tool 強制套用目前使用者與 project scope；模型不能透過參數擴大資料範圍。
- arXiv 匯入、文件刪除等有副作用操作必須由使用者明確確認；LLM 只能提出候選或建議。
- Agent 設定最大步數、每類 tool call 次數、timeout、輸入/輸出長度與可處理文件數；不得無限循環或無限重試。
- LLM 輸出不得直接作為 SQL、HTML、檔案路徑、object key 或 command 執行；結構化輸出必須經 schema 和 allowlist 驗證。
- 建立 prompt-injection 測試文件，驗證惡意文字不能跨 project 檢索、取得 secrets、呼叫未授權工具或繞過匯入確認。

### API, Browser, and External Network Security

- 正式環境只提供 HTTPS；CORS 只允許明確設定的前端 origins，不使用 wildcard credentials。
- 若 authentication 使用 cookie，必須設定 `HttpOnly`、`Secure` 與適當 `SameSite`，並依請求模式加入 CSRF 防護。
- 使用安全 Markdown renderer 並 sanitize LLM、論文 metadata、檔名和引用文字；禁止未處理的 raw HTML 與不必要的 `dangerouslySetInnerHTML`。
- 設定 Content Security Policy、`X-Content-Type-Options: nosniff`、Referrer Policy、frame 限制及其他安全 headers。
- 資料庫只使用 ORM/參數化查詢；排序欄位、metadata filters、全文搜尋設定與其他動態參數使用 allowlist。
- arXiv 匯入 API 只接收並驗證 paper ID，由後端組合允許的官方 URL；限制 host、redirect、response size 與 timeout，禁止任意 URL 和內網位址以防 SSRF。

### Secrets, Privacy, Abuse Prevention, and Logging

- `.env`、service-role key、資料庫/S3/LLM/Langfuse credentials 不得提交 Git；repo 只提供無秘密的 `.env.example`。
- 前端只能取得公開所需設定；service-role key 和其他高權限 secrets 只能存在 backend/worker/secret store。
- 對登入、上傳、arXiv 搜尋/下載、問答、SSE、ingestion、report 與 Agent tools 設定 per-user/IP rate limit、配額、timeout 和 concurrency limit；超限使用 `429`。
- Logs/traces 不記錄 JWT、API keys、完整 PDF、完整私人 prompt 或模型 context；只保留 request/job ID、必要資源 ID、事件、狀態、延遲與安全錯誤碼。
- Langfuse 預設遮罩敏感欄位，允許停用 prompt/output 內容記錄；監控服務失效不得阻塞核心產品。
- 定義刪除專案時 PDF、chunks、embeddings、messages、notes、reports、jobs 與 traces 的刪除/保留規則，避免只刪資料庫表面紀錄。
- 記錄並監控重複 `401/403`、跨 project 存取、上傳驗證失敗、parser timeout、SSRF 阻擋、rate-limit、Agent 超步數及異常 queue depth。

### V1 Security Acceptance Criteria

- User A 即使取得 User B 的所有資源 UUID，也無法讀取、修改、刪除、下載、串流或建立相關背景任務。
- 偽造、過期、錯誤 issuer/audience/algorithm 的 JWT 全部被拒絕，且不洩漏驗證細節或 token。
- 偽裝成 PDF、超出限制、路徑型檔名、損壞或解析逾時的檔案被安全拒絕，不產生可查詢的半成品。
- 惡意 PDF/arXiv 內容不能使 Agent 取得其他專案資料、呼叫不存在或未授權工具、匯入/刪除文件或輸出 secrets。
- 任意 URL、redirect 至非 allowlist host、內網與 metadata service 位址不能透過 arXiv 匯入功能被後端存取。
- LLM 產生的 HTML/JavaScript 以文字或經清理內容顯示，不會在瀏覽器執行。
- Secrets scanning、dependency scanning、SAST 與 container scanning 在 CI 執行；高嚴重度問題必須修正或留下明確風險接受紀錄。

## Delivery Milestones

測試與功能同步開發；每個功能只有在 unit/integration tests 與當週驗收案例通過後才算完成：

1. 第 1 週：monorepo、Compose、Postgres/pgvector、MinIO、Redis、Supabase 登入、專案 CRUD；同時建立 CI、backend/frontend test harness、JWT validation、deny-by-default、auth 與跨使用者 ownership tests。
2. 第 2 週：PDF 上傳、Celery ingestion、文件狀態、PyMuPDF 解析、頁碼與 chunk 儲存；同步完成 private bucket、signed URL、檔案 signature/大小/頁數驗證、worker resource limits，以及重複上傳、任務失敗/重試測試。
3. 第 3 週：BGE-M3 dense retrieval、Qwen3 問答、SSE 串流、引用與 PDF 定位；同步加入 retriever、citation mapping、SSE contract 與第一條 Playwright 核心流程。
4. 第 4 週：有限對話記憶、筆記、證據不足拒答、10 題初始 RAG 評估集；將評估集加入可重複執行的 regression suite。
5. 第 5 週：arXiv 搜尋/確認匯入、LangGraph 受控 Agent、工具執行紀錄；同步完成 arXiv host allowlist/SSRF 防護、tool 最小權限、prompt-injection 測試、最大步數、timeout、human confirmation 與外部 API failure 測試。
6. 第 6 週：Postgres 全文檢索、RRF、reranker、比較報告與 20–30 題評估集；保存 dense/hybrid/reranker 的比較結果。
7. 第 7 週：效能、故障注入與可觀測性；完成 OpenTelemetry、Prometheus、Grafana、Loki、Tempo、Langfuse 與 Flower，並補足全流程 E2E 和基本 load test。
8. 第 8 週：k3d/Kubernetes、部署 smoke tests、短期雲端部署、雙語 README、架構圖、Grafana 截圖、demo 影片與履歷敘述。

若時間不足，第 7–8 週依序降級：雲端常駐、完整 Loki/Tempo dashboard、進階 Agent trace；不可犧牲每週自動測試、引用正確性、資料隔離與 ingestion 重試。

## Test Plan and Acceptance

### 測試策略與工具

- Frontend unit/component：`Vitest`、`React Testing Library`、`user-event`、`MSW`。
  - 測試表單、文件狀態、串流訊息 reducer、引用互動、loading/error/empty states 與 API mocking。
- Backend unit：`pytest`、`pytest-asyncio`、`pytest-mock`、`freezegun`。
  - 測試 chunk metadata、query rewriting、RRF、citation mapping、ownership policy、LangGraph node 與錯誤分支。
  - LLM、embedding、arXiv、object storage 與 Celery 在 unit tests 使用 deterministic fakes，不呼叫真實外部服務。
- Integration：`pytest`、FastAPI `TestClient`/`httpx`、`Testcontainers`。
  - 使用真實 Postgres/pgvector、Redis、MinIO 測試 repository、migration、向量查詢、上傳與 Celery ingestion。
  - 測試 ingestion 失敗/重試/重複上傳、JWT 無效、跨使用者存取，以及 arXiv 未確認不得下載。
- API contract：由 FastAPI OpenAPI schema 驗證 request/response；可加入 `Schemathesis` 對 API 做 property-based contract tests。
- End-to-end：`Playwright`。
  - 測試登入、建立專案、上傳、等待索引、提問、串流回答、PDF 引用定位、保存筆記與生成比較報告。
- RAG evaluation：版本控制的 JSONL dataset、`pytest` regression runner、`Ragas` 輔助評估與自訂 deterministic metrics。
  - 逐步建立 20–30 題，涵蓋單篇、跨篇、中文問英文、不可回答與 citation support。
  - 記錄 Top-k evidence recall、MRR、citation correctness、拒答 precision/recall、回答延遲與 token/推論成本。
  - LLM-as-judge 只作輔助，檢索命中、頁碼、引用與拒答仍以可重複的規則或人工標註為準。
  - 比較 dense、hybrid、hybrid + reranker，只有評估改善才保留額外複雜度。
- Load/resilience：`k6` 執行小型負載與 SSE 連線測試；以停止 Ollama/Redis/worker 的方式驗證 timeout、重試和錯誤訊息。
- CI：GitHub Actions 在每個 pull request 執行 lint、type check、unit tests、integration tests、frontend build 與核心 Playwright smoke test；較慢的完整 RAG evaluation 和 k3d tests 可手動或排程執行。
- Security CI：`Gitleaks` 掃描 secrets、`Semgrep` 執行 SAST、`pip-audit`/`pnpm audit` 掃描 dependencies、`Trivy` 掃描 container image 與 IaC；Dependabot/Renovate 建立依賴更新 PR。
- Coverage：Python 使用 `pytest-cov`，前端使用 Vitest coverage；coverage 是缺口提示，不以單一百分比取代行為驗收。

### 可觀測性與營運工具

- `OpenTelemetry SDK + Collector`：統一 FastAPI、Celery、模型與 retrieval 的 traces/metrics context。
- `Prometheus`：收集 API latency/error rate、SSE duration、Celery queue depth、job duration、retrieval latency 與模型呼叫指標。
- `Grafana`：核心 dashboard 顯示 request rate、p95 latency、error rate、佇列積壓、ingestion 成功率與 RAG latency breakdown。
- `Loki`：集中收集 Next.js、FastAPI、Celery 與基礎服務的結構化 logs。
- `Tempo`：保存 distributed traces，追蹤一次問題經過 API、retrieval、LangGraph、LLM 與 citation generation 的耗時。
- `Langfuse`：保存 prompt、模型輸入輸出、tool calls、token/延遲與 RAG evaluation results；敏感內容需遮罩並可關閉完整內容記錄。
- `Flower`：查看 Celery worker、task status、retry 與 queue 狀態，作為開發與 demo 的任務操作介面。
- Grafana、Loki、Tempo、Langfuse 與 Flower 採獨立 Compose observability profile；核心產品在它們未啟動時仍必須正常運作。

### Acceptance

- Docker Compose 與 k3d 均能從乾淨環境啟動並通過 smoke tests。
- API、worker、Redis、Postgres、MinIO 任一服務重啟後，既有資料與可重試任務保持一致。
- Ollama 不可用時顯示可理解錯誤，不產生無引用的替代答案。
- 每項功能的 pull request 必須包含或更新對應測試；不能用第 7 週補測試取代開發期間的驗證。

## Assumptions and Defaults

- 第一階段只支援具有文字層的學術 PDF；可保留公式文字與原始頁面引用，但不承諾可靠的公式推理。
- 圖片理解、結構化表格、公式辨識/搜尋/解釋與掃描 PDF OCR 統一列入第二階段；知識圖譜與模型微調仍不在目前範圍內。
- 中文 UI、英文程式碼與 API naming、雙語 README。
- 本機為主要完整運行環境；Kubernetes 使用 k3d 驗證，雲端只在展示期間開啟。
- 線上環境預設使用有配額限制的雲端模型 provider；不維持昂貴的常駐 GPU。
- OpenTelemetry、Prometheus、Grafana、Loki、Tempo、Langfuse 與 Flower 以獨立 observability profile 提供本地監控；監控故障不影響核心問答。
- 專案暫定名稱 `ResearchFlow AI`，正式建立 repo 前可再更名。

## Coding Style and Architecture Conventions

### Frontend

- 採用 Next.js App Router、TypeScript `strict`、ESLint flat config 與 Prettier。
- 遵循 Airbnb React Style Guide 的可讀性與元件設計原則，但不直接繼承完整 Airbnb ESLint preset，避免與 TypeScript、React Server Components、Next.js 和新版 ESLint 規則衝突。
- ESLint 至少啟用 Next.js `core-web-vitals`、typed `typescript-eslint`、React Hooks 與 JSX accessibility 規則；ESLint 負責程式品質，Prettier 負責排版，兩者不設定重複或衝突的格式規則。
- 架構參考 Bulletproof React，但配合 App Router 採 feature-based organization：

```text
web/src/
├─ app/                    # routes、layouts、route handlers
├─ features/
│  ├─ projects/
│  ├─ documents/
│  ├─ research-chat/
│  ├─ arxiv-search/
│  └─ notes/
├─ components/ui/          # 真正跨功能共用的 UI
├─ lib/                    # API client、auth、config
├─ hooks/                  # 真正跨功能共用的 hooks
└─ types/                  # 跨功能共用型別
```

- Feature 內可包含 `api/`、`components/`、`hooks/`、`schemas/`、`types/`、`utils/`；其他 feature 不得深入引用其內部實作。
- `app/` 只負責 routing、layout 與功能組合，不堆放大量商業邏輯；共用程式只有在確實被多個 feature 使用後才移至 shared folders。
- React Server Component 為預設；只有需要互動狀態、effects、event handlers 或 browser APIs 時才使用 `"use client"`。
- 禁止建立無明確邊界的全域大型 `utils.ts`、`types.ts`、`services.ts`。
- 命名規則：
  - React components、types、interfaces：`PascalCase`。
  - functions、variables、hooks：`camelCase`；hook 必須以 `use` 開頭。
  - 真正不變的 module constants：`UPPER_SNAKE_CASE`。
  - files、route folders：`kebab-case`。
  - boolean：使用 `is`、`has`、`can`、`should` 前綴。
  - event handlers：內部使用 `handleSubmit`，callback props 使用 `onSubmit`。

### Backend

- 遵循 Google Python Style Guide 的命名、型別、docstring 與可讀性原則；實際格式完全交由 Ruff formatter 決定。
- 使用 Ruff lint、format、import sorting，並使用 mypy 執行靜態型別檢查；所有 public functions、service/provider interfaces、Agent tools 與 LangGraph state/nodes 必須提供型別。
- Ruff 規則從明確且低衝突的集合開始，不直接啟用 `ALL`：`E`、`F`、`I`、`UP`、`B`、`SIM`、`C4`、`PIE`、`RUF`、`ASYNC`、`S`；formatter 不相容的純格式規則必須停用。
- Docstring 優先用於 public interfaces、domain rules、Agent tools、LangGraph nodes、安全/資料隔離邏輯與非直觀 RAG 演算法；不強制替每個簡單 private helper 撰寫無資訊價值的 docstring。
- 採 FastAPI modular monolith 與 domain-oriented modules：

```text
backend/app/
├─ api/                    # FastAPI app、middleware、dependencies
├─ core/                   # config、security、logging
├─ modules/
│  ├─ projects/
│  ├─ documents/
│  ├─ research/
│  ├─ arxiv/
│  └─ notes/
├─ rag/                    # chunking、retrieval、reranking、citation
├─ agents/                 # LangGraph workflows、nodes、tools
├─ providers/              # LLM、embedding、storage、external APIs
├─ db/                     # engine、base、migration integration
└─ worker/                 # Celery entrypoint、tasks
```

- Domain module 視需要包含 `router.py`、`schemas.py`、`service.py`、`repository.py`、`models.py`、`exceptions.py`；不為簡單 CRUD 強制建立沒有價值的抽象層。
- Router 只處理 HTTP parsing、dependency injection 與 response mapping；商業規則放在 service/domain，資料查詢與 ownership scope 放在 repository/query layer。
- Pydantic schemas、SQLAlchemy models 與 domain objects 不互相混用；LangChain `Document` 等框架型別不得成為核心資料模型。

### API Naming and Behavior

- 遵循 Google API Design Guide 的 resource-oriented 原則；URL 使用複數名詞與 `kebab-case`，不得使用 `/getProject`、`/createDocument` 等動詞型 CRUD 路徑。
- API 統一使用 `/api/v1`；ID 使用 UUID；時間使用 ISO 8601 UTC。
- URL/query/JSON 對外欄位使用 `camelCase`，Python 內部使用 `snake_case`，由 Pydantic aliases 負責轉換。
- 分頁統一使用 `pageSize`、`pageToken`；列表回傳 `items` 與 `nextPageToken`。
- CRUD 使用標準 HTTP verbs：

```http
GET    /api/v1/projects
POST   /api/v1/projects
GET    /api/v1/projects/{projectId}
PATCH  /api/v1/projects/{projectId}
DELETE /api/v1/projects/{projectId}

GET    /api/v1/projects/{projectId}/documents
POST   /api/v1/projects/{projectId}/documents
GET    /api/v1/documents/{documentId}
DELETE /api/v1/documents/{documentId}
```

- 只有非 CRUD 行為才使用 action endpoint，例如 `POST /documents/{documentId}:retry`、`POST /arxiv:search`、`POST /arxiv/{paperId}:import`。
- 建立非同步 ingestion/report job 時回傳 `202 Accepted`、job resource/location 和可查詢的 job ID，不讓 HTTP request 等待背景工作完成。
- SSE endpoint 的 URL 與 event contract 在 API 設計階段定案；event types 至少包含 `status`、`token`、`citation`、`tool`、`done`、`error`，並維持向後相容。

### API Error Handling

- 採 RFC Problem Details 概念並加入穩定的 application error code；所有 API 使用相同 envelope：

```json
{
  "type": "https://researchflow.dev/errors/document-not-ready",
  "title": "Document is not ready",
  "status": 409,
  "code": "DOCUMENT_NOT_READY",
  "detail": "The document has not finished indexing.",
  "requestId": "req_123",
  "errors": []
}
```

- HTTP status 表達通用錯誤類別；`code` 供前端穩定判斷；`detail` 只能包含安全、可顯示的說明；`requestId` 對應 logs/traces；欄位錯誤放入 `errors`。
- 正式環境不得回傳 stack trace、SQL、內部檔案路徑、provider response body、JWT 或 secrets。
- 狀態碼基準：`400` 操作錯誤、`401` token 無效、`403` 權限不足、`404` 資源不存在、`409` 狀態衝突、`413` 檔案過大、`415` 不支援媒體類型、`422` 欄位驗證、`429` rate limit、`500` 非預期錯誤、`503` 相依服務不可用。
- 對其他使用者擁有的私人資源可統一回傳 `404`，避免洩漏資源是否存在；內部 logs 仍記錄真正的 authorization failure。

### Enforcement

- Editor 可使用 format-on-save，但 CI 結果才是唯一標準；不得依賴個人 IDE 設定維持風格。
- Pull request merge gates 必須包含：frontend format/lint/typecheck/tests、backend Ruff format check/lint/mypy/pytest，以及 OpenAPI/contract checks。
- 以 ESLint import boundaries 限制 frontend feature imports；後端以 import/layer tests 防止 domain/service 反向依賴 API、framework 或 infrastructure implementation。
- 自動產生的 OpenAPI client、migration 與 generated files 需明確標示，不套用不適合的手動風格規則。
- Style exception 必須局部、附原因並使用精確 rule code；禁止以 file-wide ignore 隱藏一般問題。
