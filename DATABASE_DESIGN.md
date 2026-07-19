# ResearchFlow AI：V1 Database Design

本文件描述 V1 的 PostgreSQL/pgvector 資料模型。Supabase `auth.users` 是外部身分來源；應用程式資料庫只保存 `profiles`，不保存密碼。

## Design Principles

- `Project` 是資料與授權隔離邊界。
- 所有子資源必須能可靠追溯到 `project_id`；授權由後端透過 `projects.owner_id == JWT.sub` 驗證。
- 原始 PDF 存在 MinIO/S3；PostgreSQL 只保存 object key、metadata、chunks、embeddings 與引用。
- Redis/Celery 負責工作傳遞；PostgreSQL `jobs` 才是提供產品與前端查詢的持久狀態。
- Citation 保存回答當下的 evidence snapshot，避免重新切塊或刪除來源後破壞歷史回答。
- 核心關聯使用正式欄位與 foreign key，不把所有資料塞進 `JSONB`。
- 所有 timestamps 使用 `timestamptz` 並保存 UTC。
- Public IDs 使用 UUID，但 UUID 不是授權機制，所有存取仍需驗證 ownership。

## ER Model

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "sub maps to id"
    PROFILES ||--o{ PROJECTS : owns

    PROJECTS ||--o{ DOCUMENTS : contains
    DOCUMENTS ||--o{ DOCUMENT_CHUNKS : split_into

    PROJECTS ||--o{ CONVERSATIONS : contains
    CONVERSATIONS ||--o{ MESSAGES : contains
    MESSAGES ||--o{ MESSAGE_CITATIONS : supports
    DOCUMENTS ||--o{ MESSAGE_CITATIONS : referenced_by
    DOCUMENT_CHUNKS ||--o{ MESSAGE_CITATIONS : evidence

    PROJECTS ||--o{ NOTES : contains
    MESSAGES o|--o{ NOTES : source_of

    PROJECTS ||--o{ REPORTS : contains
    REPORTS ||--o{ REPORT_DOCUMENTS : compares
    DOCUMENTS ||--o{ REPORT_DOCUMENTS : included_in
    REPORTS ||--o{ REPORT_CITATIONS : supported_by
    DOCUMENTS ||--o{ REPORT_CITATIONS : referenced_by
    DOCUMENT_CHUNKS ||--o{ REPORT_CITATIONS : evidence

    PROJECTS ||--o{ JOBS : has
    DOCUMENTS o|--o{ JOBS : ingestion_target
    REPORTS o|--o{ JOBS : report_target

    PROJECTS ||--o{ AGENT_RUNS : has
    MESSAGES o|--o{ AGENT_RUNS : produces
    REPORTS o|--o{ AGENT_RUNS : produces
    AGENT_RUNS ||--o{ TOOL_CALLS : invokes
```

授權路徑：

```text
JWT.sub
→ profiles.id
→ projects.owner_id
→ project 底下所有 documents、messages、notes、reports
```

後端查詢必須包含等價條件：

```sql
WHERE resource.project_id = :project_id
  AND project.owner_id = :current_user_id
```

## 1. profiles

對應 Supabase 使用者，不保存密碼。

```sql
profiles
--------
id              uuid primary key
display_name    varchar(100)
avatar_url      text
created_at      timestamptz not null
updated_at      timestamptz not null
```

- `id` 使用 Supabase JWT 的 `sub`。
- Email 可選擇同步作顯示，但不得作為授權依據。
- Supabase 帳號刪除時，需要另外清理應用資料。

## 2. projects

研究主題與主要資料隔離邊界。

```sql
projects
--------
id              uuid primary key
owner_id        uuid not null references profiles(id)
name            varchar(150) not null
description     text
created_at      timestamptz not null
updated_at      timestamptz not null
deleted_at      timestamptz
```

```sql
create index ix_projects_owner_created
on projects(owner_id, created_at desc);
```

- `deleted_at` 支援 soft delete。
- Project 刪除涉及 object storage 與多張子表，應由背景清理工作完成。

## 3. documents

一篇上傳或從 arXiv 匯入的論文。

```sql
documents
---------
id                  uuid primary key
project_id          uuid not null references projects(id)
source_type         varchar(20) not null
status              varchar(30) not null

title               text
authors              jsonb
abstract             text
published_at         timestamptz
arxiv_id             varchar(50)

original_filename   text
object_key           text not null
content_hash         varchar(64) not null
mime_type            varchar(100) not null
file_size            bigint not null
page_count           integer

parser_version       varchar(50)
chunker_version      varchar(50)
embedding_model      varchar(100)
embedding_dimension integer

failure_code         varchar(100)
failure_detail       text

created_at           timestamptz not null
updated_at           timestamptz not null
ready_at             timestamptz
deleted_at           timestamptz
```

`source_type`：`upload`、`arxiv`。

`status`：`uploading`、`queued`、`parsing`、`chunking`、`embedding`、`ready`、`failed`、`deleting`。

Constraints/indexes：

```sql
check (source_type in ('upload', 'arxiv'))
check (file_size > 0)
check (page_count is null or page_count > 0)
unique (object_key)

create index ix_documents_project_status
on documents(project_id, status);

create index ix_documents_project_created
on documents(project_id, created_at desc);

create unique index ux_documents_project_hash_active
on documents(project_id, content_hash)
where deleted_at is null;

create unique index ux_documents_project_arxiv_active
on documents(project_id, arxiv_id)
where arxiv_id is not null and deleted_at is null;
```

## 4. document_chunks

RAG 檢索的核心資料。

```sql
document_chunks
---------------
id                  uuid primary key
document_id         uuid not null references documents(id)
chunk_index         integer not null
page_start          integer not null
page_end            integer not null
section_title       text
content             text not null
token_count         integer not null
bounding_boxes      jsonb
metadata            jsonb
embedding           vector(1024)
search_vector       tsvector
created_at          timestamptz not null
```

- 使用 `page_start/page_end` 支援橫跨兩頁的 chunk。
- `bounding_boxes` 保存 PDF viewer 高亮位置。
- `search_vector` 與 GIN index 可到 Week 6 hybrid search 再加入。

```sql
unique (document_id, chunk_index)
check (page_start > 0)
check (page_end >= page_start)
check (token_count > 0)

create index ix_chunks_document_index
on document_chunks(document_id, chunk_index);

-- 實際 operator class 依 embedding similarity metric 定案
create index ix_chunks_embedding_hnsw
on document_chunks using hnsw (embedding vector_cosine_ops);

create index ix_chunks_search_vector
on document_chunks using gin (search_vector);
```

`bounding_boxes` 範例：

```json
[
  {
    "pageNumber": 4,
    "x0": 72.1,
    "y0": 183.5,
    "x1": 521.8,
    "y1": 294.2
  }
]
```

## 5. conversations

```sql
conversations
-------------
id              uuid primary key
project_id      uuid not null references projects(id)
title           varchar(200)
created_at      timestamptz not null
updated_at      timestamptz not null
deleted_at      timestamptz
```

```sql
create index ix_conversations_project_updated
on conversations(project_id, updated_at desc);
```

## 6. messages

保存使用者問題與 AI 回答。

```sql
messages
--------
id                  uuid primary key
conversation_id     uuid not null references conversations(id)
parent_message_id   uuid references messages(id)
role                varchar(20) not null
status              varchar(30) not null
answer_type         varchar(30)
content             text not null default ''
rewritten_query     text
model_provider      varchar(50)
model_name          varchar(100)
prompt_version      varchar(50)
input_token_count   integer
output_token_count  integer
error_code          varchar(100)
error_detail        text
created_at          timestamptz not null
completed_at        timestamptz
```

`role`：`user`、`assistant`。

`status`：`pending`、`retrieving`、`generating`、`completed`、`failed`、`cancelled`。

`answer_type`：`grounded_answer`、`insufficient_evidence`、`clarification`。

證據不足仍是成功完成的回答，因此建議使用 `status = completed` 搭配 `answer_type = insufficient_evidence`。

```sql
create index ix_messages_conversation_created
on messages(conversation_id, created_at);
```

## 7. message_citations

一則 AI 回答引用的 evidence snapshot。

```sql
message_citations
-----------------
id                  uuid primary key
message_id          uuid not null references messages(id)
document_id         uuid references documents(id)
chunk_id            uuid references document_chunks(id)
citation_order      integer not null
page_start          integer not null
page_end            integer not null
quoted_text         text not null
document_title      text not null
bounding_boxes      jsonb
retrieval_score     double precision
reranker_score      double precision
created_at          timestamptz not null
```

- `quoted_text`、`document_title` 與頁碼刻意重複保存，作為回答當下的引用快照。
- `message_id` 使用 `ON DELETE CASCADE`。
- `document_id`、`chunk_id` 使用 `ON DELETE SET NULL`，刪除來源後仍保留歷史引用文字。

```sql
unique (message_id, citation_order)
check (citation_order > 0)
```

## 8. notes

```sql
notes
-----
id                  uuid primary key
project_id          uuid not null references projects(id)
source_message_id   uuid references messages(id)
title               varchar(200) not null
content             text not null
citation_snapshot   jsonb
created_at          timestamptz not null
updated_at          timestamptz not null
```

- `source_message_id` 使用 `ON DELETE SET NULL`，避免刪除 conversation 時連帶刪除使用者筆記。
- `citation_snapshot` 保存筆記建立當下的引用。

## 9. reports

```sql
reports
-------
id                  uuid primary key
project_id          uuid not null references projects(id)
title               varchar(200) not null
research_question   text not null
status              varchar(30) not null
content             text
model_provider      varchar(50)
model_name          varchar(100)
prompt_version      varchar(50)
failure_code        varchar(100)
failure_detail      text
created_at          timestamptz not null
updated_at          timestamptz not null
completed_at        timestamptz
```

`status`：`queued`、`retrieving`、`generating`、`completed`、`failed`、`cancelled`。

## 10. report_documents

Report 與 Document 的 many-to-many 關聯。

```sql
report_documents
----------------
report_id       uuid references reports(id)
document_id     uuid references documents(id)
display_order   integer not null
created_at      timestamptz not null

primary key (report_id, document_id)
unique (report_id, display_order)
check (display_order > 0)
```

## 11. report_citations

```sql
report_citations
----------------
id                  uuid primary key
report_id           uuid not null references reports(id)
document_id         uuid references documents(id)
chunk_id            uuid references document_chunks(id)
citation_order      integer not null
section_key         varchar(100)
page_start          integer not null
page_end            integer not null
quoted_text         text not null
document_title      text not null
bounding_boxes      jsonb
retrieval_score     double precision
reranker_score      double precision
created_at          timestamptz not null
```

`section_key` 可使用 `methods`、`datasets`、`results`、`limitations`、`research_gaps`。

報告引用與聊天引用分表，避免單一 citation table 出現大量 nullable polymorphic foreign keys。

## 12. jobs

追蹤 Celery 背景工作。

```sql
jobs
----
id                  uuid primary key
project_id          uuid not null references projects(id)
document_id         uuid references documents(id)
report_id           uuid references reports(id)
job_type            varchar(50) not null
status              varchar(30) not null
current_stage       varchar(50)
progress_percent    smallint
attempt_count       integer not null default 0
max_attempts        integer not null
celery_task_id      varchar(100)
error_code          varchar(100)
error_detail        text
created_at          timestamptz not null
started_at          timestamptz
finished_at         timestamptz
heartbeat_at        timestamptz
```

`job_type`：`document_ingestion`、`document_reindex`、`arxiv_import`、`report_generation`、`project_deletion`。

`status`：`queued`、`running`、`succeeded`、`failed`、`retrying`、`cancelled`。

```sql
check (progress_percent between 0 and 100)

check (
    (document_id is not null and report_id is null)
    or (document_id is null and report_id is not null)
    or (
        job_type = 'project_deletion'
        and document_id is null
        and report_id is null
    )
)
```

## 13. agent_runs

記錄一次 LangGraph workflow 的產品狀態。

```sql
agent_runs
----------
id                  uuid primary key
project_id          uuid not null references projects(id)
message_id          uuid references messages(id)
report_id           uuid references reports(id)
run_type            varchar(50) not null
status              varchar(30) not null
current_node        varchar(100)
step_count          integer not null default 0
model_provider      varchar(50)
model_name          varchar(100)
graph_version       varchar(50)
prompt_version      varchar(50)
started_at          timestamptz not null
finished_at         timestamptz
error_code          varchar(100)
error_detail        text
```

`run_type`：`research_answer`、`arxiv_discovery`、`comparison_report`。

即使 Langfuse 保存完整 traces，應用資料庫仍需保存最小執行狀態，確保 Langfuse 未啟動時產品仍能顯示進度與結果。

## 14. tool_calls

```sql
tool_calls
----------
id                  uuid primary key
agent_run_id        uuid not null references agent_runs(id)
tool_name           varchar(100) not null
sequence_number     integer not null
status              varchar(30) not null
input_summary       jsonb
output_summary      jsonb
started_at          timestamptz not null
finished_at         timestamptz
error_code          varchar(100)
error_detail        text
```

```sql
unique (agent_run_id, sequence_number)
```

`input_summary` 和 `output_summary` 不得保存 API keys、JWT、完整私人 PDF、未遮罩敏感 prompt 或過大的完整檢索結果。

## arXiv Search Persistence

V1 不需要永久保存每次搜尋結果：

- 搜尋結果可直接從 arXiv API 回傳。
- Redis 可提供短期 cache。
- 使用者確認匯入後才建立 `documents`。
- arXiv metadata 最終保存在 `documents`。

只有未來需要搜尋歷史、推薦分析或熱門查詢時，才新增 `arxiv_searches` 與 `arxiv_search_results`。

## Deletion Strategy

| Parent | Child | Behavior |
|---|---|---|
| Profile | Project | 不直接 cascade；建立背景清理工作 |
| Project | Conversation/Note/Report | 清理工作後刪除 |
| Project | Document | 先刪 MinIO object，再刪 DB |
| Document | Chunk | `ON DELETE CASCADE` |
| Conversation | Message | `ON DELETE CASCADE` |
| Message | Message citation | `ON DELETE CASCADE` |
| Message | Note | `ON DELETE SET NULL` |
| Document/Chunk | Citation | `ON DELETE SET NULL`，保留 snapshot |
| Report | Report documents/citations | `ON DELETE CASCADE` |
| Agent run | Tool calls | `ON DELETE CASCADE` |

Project/Document 刪除流程：

```text
標記 deleting
→ Celery 刪除 MinIO object
→ 清理 chunks 與相關資料
→ 完成 hard delete 或保留 tombstone
```

## Common Database Rules

### UUID

```sql
id uuid primary key default gen_random_uuid()
```

### Status Fields

V1 優先使用 `varchar + CHECK`，不使用 PostgreSQL enum，以降低未來調整狀態時的 migration 成本。

### JSONB

適合保存：authors、bounding boxes、parser metadata、tool summaries、citation snapshots。

不適合保存：owner/project IDs、document status、需要 join/filter/index 的核心欄位。

### Errors

資料庫只保存穩定的 `error_code` 與安全的 `error_detail`；不得包含 JWT、API key、完整 provider response 或敏感文件內容。

## Migration Order

建議 Alembic 建立順序：

1. `profiles`
2. `projects`
3. `documents`
4. `document_chunks`
5. `conversations`
6. `messages`
7. `message_citations`
8. `notes`
9. `reports`
10. `report_documents`
11. `report_citations`
12. `jobs`
13. `agent_runs`
14. `tool_calls`
15. pgvector、HNSW 與 full-text indexes

### Delivery by Week

- Week 1：`profiles`、`projects`。
- Week 2：`documents`、`document_chunks`、`jobs`。
- Week 3：`conversations`、`messages`、`message_citations`。
- Week 4：`notes`。
- Week 5：`agent_runs`、`tool_calls`。
- Week 6：`reports`、`report_documents`、`report_citations`、full-text index。

不需要在第一週一次建立所有 tables；每個 migration 應與當週實際功能、測試和 rollback 一起完成。
