-- ============================================================================
-- OffByOne (AI_CS_Tutor) — Initial Supabase PostgreSQL Schema & RLS Baseline
-- Migration: 001_initial_schema.sql
--
-- Derived from live queries in api/services/database/database.py, api/modules/*,
-- and web/services/*. Columns/constraints marked with `-- TODO: verify with live Supabase`
-- should be cross-checked against the live Supabase Table Editor before applying
-- to a production database.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. USERS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email        text NOT NULL UNIQUE,
    full_name    text NOT NULL DEFAULT 'User',
    password_hash text NOT NULL, -- Sensitive: never expose to anon/authenticated
    role         text NOT NULL DEFAULT 'student'
                 CHECK (role IN ('student', 'tutor', 'admin')), -- TODO: verify with live Supabase
    account_type text NOT NULL DEFAULT 'registered'
                 CHECK (account_type IN ('registered', 'guest')), -- TODO: verify with live Supabase
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_role  ON public.users (role);

-- ============================================================================
-- 2. KNOWLEDGE DOCUMENTS (Syllabi / Course PDFs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.knowledge_documents (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL,
    file_url     text, -- TODO: verify with live Supabase (NOT NULL?)
    file_size    text,
    status       text NOT NULL DEFAULT 'indexed', -- TODO: verify with live Supabase (CHECK constraint?)
    chunks_count integer NOT NULL DEFAULT 0,
    indexed_at   timestamptz DEFAULT now(),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_documents_status ON public.knowledge_documents (status);

-- ============================================================================
-- 3. ROADMAP NODES (Skill Tree DAG)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.roadmap_nodes (
    id                text PRIMARY KEY, -- Slug ID, e.g. 'avl-tree', 'oop-classes-encapsulation'
    short_code        text NOT NULL DEFAULT '',
    label             text NOT NULL,
    description       text NOT NULL DEFAULT '',
    target_complexity text NOT NULL DEFAULT 'O(N)',
    sequence_order    integer NOT NULL DEFAULT 0,
    prerequisites     jsonb NOT NULL DEFAULT '[]'::jsonb, -- Array of roadmap_nodes.id; TODO: verify with live Supabase (text[] vs jsonb)
    socratic_profile  jsonb NOT NULL DEFAULT '{}'::jsonb, -- { primarySlideReference, keyInvariants, ... }
    document_id       uuid REFERENCES public.knowledge_documents(id) ON DELETE SET NULL, -- TODO: verify with live Supabase (ON DELETE behavior)
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_roadmap_nodes_sequence_order ON public.roadmap_nodes (sequence_order);
CREATE INDEX IF NOT EXISTS idx_roadmap_nodes_document_id    ON public.roadmap_nodes (document_id);

-- ============================================================================
-- 4. TASKS (Theory / Quiz / Coding per Node)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.tasks (
    id             text PRIMARY KEY, -- e.g. 'dsa-foundations-task-1'
    node_id        text NOT NULL REFERENCES public.roadmap_nodes(id) ON DELETE CASCADE,
    task_type      text NOT NULL CHECK (task_type IN ('theory', 'quiz', 'coding')), -- TODO: verify with live Supabase
    title          text NOT NULL,
    description    text NOT NULL DEFAULT '',
    sequence_order integer NOT NULL DEFAULT 1,
    content        jsonb NOT NULL DEFAULT '{}'::jsonb, -- Markdown, quiz options/isCorrect, coding starterCode/testCases
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tasks_node_id        ON public.tasks (node_id);
CREATE INDEX IF NOT EXISTS idx_tasks_sequence_order ON public.tasks (sequence_order);

-- ============================================================================
-- 5. USER PROGRESS (1 row per user, upserted via on_conflict=user_id)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_progress (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
    roadmap_flow_state text NOT NULL DEFAULT 'empty', -- 'empty' | 'ready'; TODO: verify with live Supabase
    completed_tasks    jsonb NOT NULL DEFAULT '{}'::jsonb,
    quiz_answers       jsonb NOT NULL DEFAULT '{}'::jsonb,
    code_drafts        jsonb NOT NULL DEFAULT '{}'::jsonb,
    hints_remaining    jsonb NOT NULL DEFAULT '{"default": 3}'::jsonb, -- Must be jsonb object, not integer
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_progress_user_id ON public.user_progress (user_id);

-- ============================================================================
-- 6. CODE SUBMISSIONS (Workspace Coding Judge History)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.code_submissions (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    task_id           text NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
    action_type       text NOT NULL DEFAULT 'submit', -- 'submit' | 'run'; TODO: verify with live Supabase
    status            text NOT NULL,                  -- 'success' | 'failed' | 'compilation_error'
    code              text NOT NULL,
    language          text NOT NULL DEFAULT 'C++',
    passed_test_cases integer NOT NULL DEFAULT 0,
    total_test_cases  integer NOT NULL DEFAULT 0,
    runtime_ms        integer NOT NULL DEFAULT 0,
    memory_mb         text NOT NULL DEFAULT '0 MB',   -- TODO: verify with live Supabase (text vs numeric)
    stdout            text DEFAULT '',
    error_details     text,
    test_case_results jsonb NOT NULL DEFAULT '[]'::jsonb,
    submitted_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_code_submissions_user_id      ON public.code_submissions (user_id);
CREATE INDEX IF NOT EXISTS idx_code_submissions_task_id      ON public.code_submissions (task_id);
CREATE INDEX IF NOT EXISTS idx_code_submissions_submitted_at ON public.code_submissions (submitted_at DESC);

-- ============================================================================
-- 7. SECURITY: COLUMN PRIVILEGES & ROW LEVEL SECURITY (RLS)
-- Note: Backend FastAPI connects using SUPABASE_SERVICE_ROLE_KEY which bypasses
-- RLS by design. All browser/client traffic goes through FastAPI, so anon and
-- authenticated direct table access is locked down below.
-- ============================================================================

-- 7.1 Strictly revoke direct access to users (especially password_hash)
REVOKE ALL ON TABLE public.users FROM anon, authenticated;
GRANT SELECT (id, email, full_name, role, account_type, created_at, updated_at)
    ON TABLE public.users TO authenticated;

-- 7.2 Revoke direct write access on curriculum & progress tables from anon/authenticated
REVOKE INSERT, UPDATE, DELETE ON TABLE
    public.knowledge_documents,
    public.roadmap_nodes,
    public.tasks,
    public.user_progress,
    public.code_submissions
FROM anon, authenticated;

-- 7.3 Enable RLS across all 6 tables
ALTER TABLE public.users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_nodes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_submissions    ENABLE ROW LEVEL SECURITY;

-- 7.4 Baseline RLS Policies (TODO: verify with live Supabase if Supabase Auth JWT is used directly)
DROP POLICY IF EXISTS "users_select_own_profile" ON public.users;
CREATE POLICY "users_select_own_profile"
    ON public.users
    FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

DROP POLICY IF EXISTS "user_progress_select_own" ON public.user_progress;
CREATE POLICY "user_progress_select_own"
    ON public.user_progress
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "code_submissions_select_own" ON public.code_submissions;
CREATE POLICY "code_submissions_select_own"
    ON public.code_submissions
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

-- Public-safe catalog metadata (read-only); `tasks` intentionally has NO public policy
-- because `tasks.content` holds quiz `isCorrect` and hidden test cases (served via FastAPI DTOs).
DROP POLICY IF EXISTS "knowledge_documents_select_public" ON public.knowledge_documents;
CREATE POLICY "knowledge_documents_select_public"
    ON public.knowledge_documents
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "roadmap_nodes_select_public" ON public.roadmap_nodes;
CREATE POLICY "roadmap_nodes_select_public"
    ON public.roadmap_nodes
    FOR SELECT
    TO anon, authenticated
    USING (true);
