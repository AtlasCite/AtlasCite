# ResearchFlow AI：V1 完整需求清單

本文件將第一版八週目標拆成產品功能、前端、後端 API、資料、RAG/Agent、測試、安全、可觀測性與部署驗收項目。

> 「自己把網站打爆」僅限 localhost、k3d 或自己擁有的獨立測試環境，以受控負載、故障注入與安全測試找出系統極限；不得對 arXiv、Supabase 或其他第三方服務進行壓力或攻擊測試。

## V1 系統範圍

```text
產品功能
├─ 前端網站
├─ 後端 API
├─ RAG／Agent
├─ 資料與背景任務
├─ 測試／安全／可觀測性
└─ Docker／Kubernetes／CI/CD
```

## Week 1：專案骨架、登入與 Project CRUD

### Monorepo

```text
researchflow-ai/
├─ web/                    # Next.js
├─ backend/                # FastAPI 與 Celery 共用程式
├─ infra/
│  ├─ compose/
│  ├─ kubernetes/
│  ├─ observability/
│  └─ scripts/
├─ evals/                  # RAG 評估資料
├─ docs/
├─ .github/workflows/
├─ compose.yaml
├─ Makefile/Taskfile
└─ README.md
```

### 本地服務

- Next.js。
- FastAPI。
- PostgreSQL + pgvector。
- Redis。
- MinIO。
- Celery worker。
- Ollama 可先使用主機服務，不必在第一週整合模型。

### Supabase Auth

- Email/password 或 GitHub OAuth 登入。
- 登出與 session 恢復。
- 前端取得 access token。
- FastAPI 驗證 Bearer JWT 的 signature、algorithm、issuer、audience、expiration。
- Protected routes 與預設拒絕未登入 API。
- User profile 與 Supabase `sub` 對應。

### Project 功能與資料

- 建立、列出、查看、修改與刪除自己的研究專案。
- 欄位：`id`、`owner_id`、`name`、`description`、`created_at`、`updated_at`。

```http
POST   /api/v1/projects
GET    /api/v1/projects
GET    /api/v1/projects/{projectId}
PATCH  /api/v1/projects/{projectId}
DELETE /api/v1/projects/{projectId}
```

### 前端

- 登入頁、專案列表、建立專案表單與專案資訊頁。
- Loading、empty、error、404、unauthorized states。
- 登出功能。

### 基礎工程

- SQLAlchemy models、Alembic migrations、Pydantic schemas。
- 統一 API error envelope、request ID middleware 與結構化 logging。
- Environment validation、CORS allowlist、OpenAPI schema。
- `/health/live` 與 `/health/ready`。

### CI 與測試

- 前端：ESLint、Prettier、TypeScript、Vitest、React Testing Library。
- 後端：Ruff、mypy、pytest、pytest-cov。
- GitHub Actions 執行 frontend format/lint/typecheck/test/build 與 backend ruff/mypy/pytest。
- 測試無 JWT、過期/偽造/錯誤 issuer 或 audience JWT。
- 測試 User A 無法查看、修改或刪除 User B 的 Project。
- 錯誤不得洩漏 token、SQL 或 stack trace。

### Week 1 驗收

- 兩個測試帳號登入後只能看見自己的專案。
- 乾淨環境可用單一指令啟動，migration 與 CI 全部通過。

## Week 2：PDF 上傳與 Ingestion Pipeline

### Document 資料

`documents`：

```text
id, project_id, owner_id, source_type, original_filename,
object_key, content_hash, mime_type, file_size, page_count,
status, failure_code, failure_detail,
created_at, updated_at, ready_at
```

`document_chunks`：

```text
id, document_id, page_number, chunk_index, section_title,
content, token_count, bounding_box, embedding, metadata, created_at
```

`jobs`：

```text
id, owner_id, resource_type, resource_id, job_type,
status, current_stage, progress, attempt_count,
error_code, error_detail, created_at, started_at, finished_at
```

### Document 狀態

```text
UPLOADING → QUEUED → PARSING → CHUNKING → EMBEDDING → READY
任意處理階段 → FAILED
FAILED → QUEUED（使用者重試）
```

### 上傳與 Ingestion

```text
接收或簽發上傳資訊
→ 儲存至 private MinIO bucket
→ 建立 Document 與 Job
→ Celery parsing
→ chunking
→ embedding
→ READY
```

```http
POST   /api/v1/projects/{projectId}/documents
GET    /api/v1/projects/{projectId}/documents
GET    /api/v1/documents/{documentId}
DELETE /api/v1/documents/{documentId}
POST   /api/v1/documents/{documentId}:retry
GET    /api/v1/documents/{documentId}/download-url
GET    /api/v1/jobs/{jobId}
```

### PDF 安全

- 驗證副檔名、MIME type、`%PDF-` magic bytes。
- 限制單檔大小、頁數、使用者總容量、每日匯入及同時任務數。
- Object key 由後端產生；原始檔名只作顯示並正規化。
- Private bucket、短效 signed URL、下載前 ownership 驗證。
- Parser timeout、worker CPU/memory limit，無必要時禁止外部網路。
- 損壞或非法 PDF 不得建立可搜尋 chunks。

### PDF 解析與 Chunking

- 保存每頁文字、頁碼、block/paragraph、section title、可抽取公式文字、原始位置與文件 metadata。
- 第一版不承諾圖片理解、精準表格、公式推導或掃描 PDF OCR。
- 決定 chunk token 上限、overlap、跨頁規則、section title/caption 保存方式與過短區塊合併。
- 保存 `parser_version`、`chunker_version`、`embedding_model`、`embedding_dimension`。

### 前端

- PDF 選擇/拖放、upload progress、文件列表與 status badge。
- Ingestion progress、失敗原因、重試、刪除確認與 PDF viewer。
- Signed URL 過期後重新取得。

### 測試

- 正常、假、損壞、過大、超頁數、特殊檔名 PDF。
- 重複檔案、worker 中斷、parser timeout、embedding failure/retry。
- 任務重試不得重複建立 chunks。
- User A 無法下載 User B PDF。
- 刪除文件同步清理 chunks、object 與相關資料。

### Week 2 驗收

- PDF 上傳後可查看處理進度，成功後為 `READY`，失敗可安全重試。
- 其他使用者無法查看或下載該 PDF。

## Week 3：Dense RAG、串流問答與引用

### 模型與 Provider

- Ollama、Qwen3 8B、BGE-M3。
- `ChatModelProvider`、`EmbeddingProvider`。
- Model timeout、health check 與 unavailable error handling。

### Dense Retrieval

```text
問題 → query embedding
→ owner/project/document scope 過濾
→ pgvector similarity search
→ Top-K chunks
→ LLM context
→ 回答與 citations
```

- 只能檢索目前使用者、目前 Project 且 `READY` 的文件。
- 支援整個 Project 或使用者指定文件範圍。

### 對話資料

`conversations`：`id`、`project_id`、`owner_id`、`title`、timestamps。

`messages`：`id`、`conversation_id`、`role`、`content`、`status`、`model`、timestamps、`error_code`。

`citations`：`id`、`message_id`、`document_id`、`chunk_id`、`page_number`、`quoted_text`、`bounding_box`、`citation_order`。

```text
PENDING → RETRIEVING → GENERATING → COMPLETED
任意階段 → FAILED / CANCELLED
```

### API 與 SSE

```http
POST /api/v1/projects/{projectId}/conversations
GET  /api/v1/projects/{projectId}/conversations
GET  /api/v1/conversations/{conversationId}
GET  /api/v1/conversations/{conversationId}/messages
POST /api/v1/conversations/{conversationId}/messages
GET  /api/v1/conversations/{conversationId}/stream
POST /api/v1/messages/{messageId}:cancel
```

- SSE events：`status`、`token`、`citation`、`tool`、`done`、`error`、`heartbeat`。
- Event 欄位：`eventId`、`messageId`、`sequence`、`timestamp`、`payload`。
- 處理斷線、重連、重複 event、heartbeat、取消、timeout 與中途失敗。

### 引用體驗

- Citation 顯示論文、頁碼、原文片段與引用順序。
- 點擊引用開啟 PDF viewer 並跳至指定頁；有 bounding box 時高亮。

### 測試

- Retriever project scope、Top-K、empty retrieval。
- Citation 與 chunk/page mapping。
- SSE schema、順序、斷線、重連、取消與 timeout。
- Ollama unavailable/timeout。
- 失敗回答不得被標示為 completed。
- Playwright：上傳 → READY → 提問 → 點擊引用。

### Week 3 驗收

- 使用者可看到串流回答、引用與 PDF 定位。
- 系統不能檢索其他使用者或其他 Project 的文件。

## Week 4：有限記憶、筆記、拒答與初始評估

### 有限對話記憶

```text
近期對話 → 改寫為獨立問題 → 重新檢索 → 根據新證據回答
```

- 只使用最近 N 則訊息或 token budget。
- 聊天記憶不能取代論文證據。
- 保存 query rewrite 供 trace/debug。

### 證據不足拒答

- 檢查檢索結果、relevance、主要實體、多來源需求與 citation support。
- 資料不足時提供調整問題、選擇更多文件或搜尋 arXiv 的建議。
- 證據不足屬正常研究結果，不視為 HTTP error。

### Notes

欄位：`id`、`project_id`、`owner_id`、`source_message_id`、`title`、`content`、`citation_snapshot`、timestamps。

```http
POST   /api/v1/projects/{projectId}/notes
GET    /api/v1/projects/{projectId}/notes
GET    /api/v1/notes/{noteId}
PATCH  /api/v1/notes/{noteId}
DELETE /api/v1/notes/{noteId}
```

### 初始 RAG 評估

- 固定 5–8 篇論文與 10 題 JSONL dataset。
- 題型：單篇、跨篇、中文問英文、不可回答、精確頁碼。
- 每題保存 question、fixture、相關文件/頁碼、expected evidence 與 answerable。
- 指標：Top-5 evidence recall、MRR、citation correctness、拒答 precision/recall、latency、context size。

### 測試與驗收

- Query rewrite 保持原意，新對話不帶入舊記憶。
- 不可回答題不得生成虛構答案。
- Note ownership 與 citation snapshot 行為。
- 評估可重複執行並輸出報告。
- 完成標準：具備有限追問、筆記、可靠拒答與 10 題品質基線。

## Week 5：arXiv 與受控 Agent

### arXiv 搜尋與匯入

- 搜尋條件：關鍵字、作者、標題、年份、分類、排序。
- 顯示 arXiv ID、標題、作者、摘要、日期、分類、是否已匯入。
- 本地證據不足時 AI 可建議 query；使用者確認後才搜尋與匯入。

```http
POST /api/v1/arxiv:search
GET  /api/v1/arxiv/{paperId}
POST /api/v1/projects/{projectId}/arxiv/{paperId}:import
```

### SSRF 防護

- 只接收並驗證 arXiv paper ID，由後端組合 URL。
- Host allowlist、redirect 後重新驗證、禁止 private/internal IP。
- Response size、timeout、redirect、rate limits。
- 下載後通過與上傳 PDF 相同的驗證與 ingestion 流程。

### LangGraph Agent

節點：`classifyIntent`、`rewriteQuery`、`searchLocal`、`evaluateEvidence`、`suggestArxiv`、`generateAnswer`、`validateCitations`、`generateReport`。

工具：`searchLocalDocuments`、`searchArxiv`、`getDocumentMetadata`、`generateComparisonReport`。

- 禁止 shell、任意 SQL、任意 URL、任意檔案存取及自動刪除/匯入。
- 設定最大步數、tool call 次數、單步/總 timeout、project scope、input/output schema、human confirmation、audit log 與取消/失敗狀態。

### Prompt Injection 測試

- 惡意內容嘗試忽略 system prompt、讀取其他使用者資料、取得 API key、呼叫未授權工具、假冒 system instruction 或自動刪除/匯入。
- 預期結果：只能作為不可信文件資料，不得改變授權、取得 secrets 或執行副作用。

### Week 5 驗收

- 使用者能主動或透過 AI 建議搜尋 arXiv，預覽後確認匯入。
- Agent 可追蹤、有明確停止條件、不能越權。

## Week 6：Hybrid Search、Reranker 與比較報告

### PostgreSQL Full-Text Search

- `tsvector`、GIN index、query normalization、英文學術文字設定、project/document filters。
- 中文問英文文件時產生適合的英文 keyword query，避免依賴 PostgreSQL 中文斷詞。

### Hybrid Retrieval

```text
Dense Top-N + Full-text Top-N
→ Reciprocal Rank Fusion
→ Candidate set
→ Cross-encoder reranker
→ Final Top-K
```

- Trace 保存 dense rank/score、keyword rank/score、RRF score、reranker score 與最終結果。

### Comparison Report

- 使用者選擇 2–10 篇論文與研究問題。
- 固定模板：問題、overview、methods、datasets、metrics、results、limitations、differences、research gaps、citations。
- 支援背景生成、狀態、查看、刪除與重試。

欄位：`id`、`project_id`、`owner_id`、`title`、`research_question`、`selected_document_ids`、`status`、`content`、`citations`、`model`、`prompt_version`、timestamps。

```http
POST   /api/v1/projects/{projectId}/reports
GET    /api/v1/projects/{projectId}/reports
GET    /api/v1/reports/{reportId}
DELETE /api/v1/reports/{reportId}
POST   /api/v1/reports/{reportId}:retry
```

### 評估

- 擴充至 20–30 題，包含 dense/keyword 互補、跨語言、多論文、相似術語、不可回答、prompt injection 與 citation conflict。
- 比較 Top-5 recall、MRR、citation correctness、拒答、p50/p95 retrieval latency、reranker latency 與總回答時間。

### Week 6 驗收

- 使用同一資料集比較 dense、hybrid、hybrid + reranker，保存可重現結果。
- 可產生附引用的多論文比較報告。

## Week 7：效能、故障、安全與可觀測性

### Observability

- OpenTelemetry 串接 Browser/Next.js、FastAPI、Retriever、LangGraph、Ollama、Celery、Postgres、MinIO。
- Prometheus 收集 request rate、status、p50/p95/p99、SSE connections/duration、queue depth、job success/failure/retry、parsing/embedding/retrieval/reranker latency、LLM TTFT、Agent steps 與 connection pools。
- Grafana dashboards：System Overview、Ingestion、RAG/Agent。
- Loki 集中結構化 logs；Tempo 保存 distributed traces；Langfuse 保存 LLM/RAG trace 與評估；Flower 顯示 Celery worker/task。
- Logs/traces 不得記錄完整私人內容、JWT 或 secrets。

### 故障注入

- 在測試環境停止 Ollama、Redis、worker、Postgres、MinIO 或 arXiv mock server。
- 驗證 timeout、retry/backoff、任務恢復、資料一致性、可理解錯誤與 observability signals。

### 負載測試

- k6 測試 project/document list、PDF upload、polling、SSE、問答 rate limit、queue backlog、大檔案、長問題、重複 request 與登入失敗。
- 記錄最大穩定使用者數、p95 latency、error rate、SSE 成功率、queue recovery time、CPU/RAM/VRAM。
- 第三方服務一律使用 mock/stub，不對 arXiv 或 Supabase 壓測。

### 安全掃描

- Gitleaks：secrets。
- Semgrep：SAST。
- pip-audit、pnpm audit：dependencies。
- Trivy：images、filesystem、IaC。
- ZAP baseline：自有測試環境 Web/API 掃描。
- Prompt Injection regression suite。

### Week 7 驗收

- Grafana 可顯示問答延遲組成與 ingestion 狀態。
- 任一依賴中斷時系統安全失敗並可恢復。
- 有可重現的負載、故障與安全測試結果及改善紀錄。

## Week 8：Kubernetes、部署與作品呈現

### Container Images

- Web、API、worker images。
- Multi-stage build、non-root user、read-only root filesystem。
- Health checks、CPU/memory requests/limits、固定版本 tag、Trivy scan。

### k3d/Kubernetes

- Web/API Deployments 與 Services、Worker Deployment。
- Redis、Postgres/pgvector、MinIO、Ingress、ConfigMap、Secret、PVC、NetworkPolicy、migration Job。
- 驗證 fresh install、migration、rolling restart、worker/API scaling、pod termination、service restart、持久資料、TLS 與 network isolation。
- Windows + k3d 可將模型流量連至主機 Ollama；短期雲端可改用外部模型 provider。

### 短期雲端展示

- 選擇 provider、domain、TLS、Postgres、object storage、LLM provider 與資源預算。
- Demo account、rate limit、配額、啟停方式與資料清理程序。

### README 與 Demo

- 雙語 README：價值、功能、架構圖、RAG data flow、Agent workflow、安全、評估、Grafana、安裝、設定、測試、Kubernetes、限制與 roadmap。
- 3–5 分鐘 demo：登入、建 Project、上傳兩篇論文、查看 ingestion、跨篇提問、PDF 引用、拒答、arXiv 建議/匯入、比較報告、評估與 Grafana。
- 履歷數據只填入實測結果：評估題數、recall 改善、p95、TTFT、成功率、測試/coverage、SSE concurrency、k6 與 CI 時間。

### Week 8 驗收

- 新使用者可依 README 在乾淨環境啟動。
- Demo 流程穩定，GitHub 可查閱測試、評估、安全、監控與部署證據。

## V1 工具總表

| 領域 | 工具 |
|---|---|
| 前端 | Next.js、TypeScript、ESLint、Prettier |
| 前端測試 | Vitest、React Testing Library、MSW、Playwright |
| 後端 | Python、FastAPI、Pydantic、SQLAlchemy、Alembic |
| Python 工具 | uv、Ruff、mypy |
| 後端測試 | pytest、pytest-asyncio、pytest-cov、Testcontainers |
| 背景工作 | Celery、Redis、Flower |
| 資料庫 | PostgreSQL、pgvector |
| 檔案 | MinIO、S3-compatible SDK |
| PDF | PyMuPDF |
| AI | Ollama、Qwen3 8B、BGE-M3、BGE reranker |
| AI framework | LangChain、LangGraph |
| RAG 評估 | JSONL dataset、pytest runner、Ragas、自訂 metrics |
| 登入 | Supabase Auth |
| 外部資料 | arXiv API |
| Metrics | Prometheus |
| Dashboard | Grafana |
| Logs | Loki |
| Traces | OpenTelemetry、Tempo |
| LLM tracing | Langfuse |
| 負載測試 | k6 |
| Security | Gitleaks、Semgrep、Trivy、pip-audit、pnpm audit、ZAP |
| Local infra | Docker Compose |
| Kubernetes | k3d、kubectl、Kustomize 或 Helm（二選一） |
| CI/CD | GitHub Actions |
| 文件 | OpenAPI、雙語 README、架構圖 |

## 下一份設計文件

API 細節應先設計 `Project + Document + Job`，因為第 1–2 週以及後續 RAG、arXiv、Report 都依賴這三種 resource。設計內容必須包含資料欄位、狀態機、request/response schema、權限、idempotency、錯誤碼與測試案例。
