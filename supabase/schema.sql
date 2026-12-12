-- ============================================================================
-- OffByOne (AI_CS_Tutor) — Consolidated PostgreSQL / Supabase Schema
-- ============================================================================
-- Single authoritative SQL script for initializing a fresh Supabase database.
-- Paste this entire file into the Supabase SQL Editor and click "Run".
--
-- Includes:
--   1. Required extensions (pgcrypto, vector)
--   2. All 9 application tables in foreign-key dependency order
--   3. Indexes & uniqueness constraints required by backend upserts
--   4. updated_at triggers
--   5. pgvector RPC functions (match_group_chunks, match_reusable_syllabus_group)
--   6. Baseline RLS & column privilege lockdown (FastAPI uses service_role)
-- ============================================================================

-- ============================================================================
-- 1. EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 2. TABLES (Ordered by Foreign-Key Dependencies)
-- ============================================================================

-- 2.1. PUBLIC.USERS
CREATE TABLE IF NOT EXISTS public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email character varying NOT NULL UNIQUE,
  full_name character varying NOT NULL,
  password_hash character varying,
  role character varying NOT NULL DEFAULT 'student'::character varying
    CHECK (role::text = ANY (ARRAY['student'::character varying, 'tutor'::character varying, 'admin'::character varying]::text[])),
  account_type character varying NOT NULL DEFAULT 'registered'::character varying
    CHECK (account_type::text = ANY (ARRAY['registered'::character varying, 'guest'::character varying]::text[])),
  policy_accepted_at timestamp with time zone,
  policy_version text,
  hint_tokens integer NOT NULL DEFAULT 0,
  roadmap_onboarding_completed boolean NOT NULL DEFAULT false,
  workspace_onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT users_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq
  ON public.users (lower(email));

CREATE INDEX IF NOT EXISTS idx_users_role
  ON public.users (role);

-- 2.2. PUBLIC.COURSE_GROUPS (1 Group = 1 Course = 1 Roadmap)
CREATE TABLE IF NOT EXISTS public.course_groups (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name character varying NOT NULL,
  source_syllabus_hash character varying,
  outline_embedding vector(1024),
  is_reusable boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT course_groups_pkey PRIMARY KEY (id),
  CONSTRAINT course_groups_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS course_groups_user_id_idx
  ON public.course_groups (user_id);

CREATE INDEX IF NOT EXISTS course_groups_syllabus_hash_idx
  ON public.course_groups (source_syllabus_hash);

-- 2.3. PUBLIC.KNOWLEDGE_DOCUMENTS
CREATE TABLE IF NOT EXISTS public.knowledge_documents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL,
  file_url text,
  file_size character varying,
  status character varying NOT NULL DEFAULT 'indexed'::character varying
    CHECK (status::text = ANY (ARRAY['reading'::character varying, 'indexing'::character varying, 'processing'::character varying, 'indexed'::character varying, 'cached'::character varying, 'error'::character varying]::text[])),
  chunks_count integer NOT NULL DEFAULT 0,
  indexed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  group_id uuid,
  user_id uuid,
  role character varying NOT NULL DEFAULT 'lecture'::character varying
    CHECK (role::text = ANY (ARRAY['syllabus'::character varying, 'lecture'::character varying]::text[])),
  pinned_node_ids text[] NOT NULL DEFAULT '{}'::text[],
  file_hash character varying,
  page_count integer NOT NULL DEFAULT 0,
  is_reusable boolean NOT NULL DEFAULT true,
  CONSTRAINT knowledge_documents_pkey PRIMARY KEY (id),
  CONSTRAINT knowledge_documents_group_id_fkey FOREIGN KEY (group_id)
    REFERENCES public.course_groups(id) ON DELETE CASCADE,
  CONSTRAINT knowledge_documents_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS knowledge_documents_group_id_idx
  ON public.knowledge_documents (group_id);

CREATE INDEX IF NOT EXISTS knowledge_documents_file_hash_idx
  ON public.knowledge_documents (file_hash);

-- 2.4. PUBLIC.DOCUMENT_CHUNKS (RAG Vector Store — 1024d)
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  file_hash character varying NOT NULL,
  page_number integer NOT NULL DEFAULT 1,
  chunk_index integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  content_length integer NOT NULL DEFAULT 0,
  embedding vector(1024),
  content_hash text,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT document_chunks_pkey PRIMARY KEY (id),
  CONSTRAINT document_chunks_file_hash_chunk_index_uq UNIQUE (file_hash, chunk_index)
);

CREATE INDEX IF NOT EXISTS document_chunks_file_hash_idx
  ON public.document_chunks (file_hash, chunk_index);

CREATE INDEX IF NOT EXISTS document_chunks_content_hash_idx
  ON public.document_chunks (content_hash)
  WHERE content_hash IS NOT NULL;

-- 2.5. PUBLIC.ROADMAP_NODES
CREATE TABLE IF NOT EXISTS public.roadmap_nodes (
  id character varying NOT NULL,
  short_code character varying NOT NULL,
  label character varying NOT NULL,
  description text NOT NULL,
  target_complexity character varying,
  sequence_order integer NOT NULL DEFAULT 1,
  prerequisites jsonb NOT NULL DEFAULT '[]'::jsonb,
  socratic_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  document_id uuid,
  group_id uuid,
  grounding_status character varying NOT NULL DEFAULT 'grounded'::character varying
    CHECK (grounding_status::text = ANY (ARRAY['grounded'::character varying, 'ungrounded'::character varying, 'update_available'::character varying]::text[])),
  retrieval_query text,
  CONSTRAINT roadmap_nodes_pkey PRIMARY KEY (id),
  CONSTRAINT roadmap_nodes_document_id_fkey FOREIGN KEY (document_id)
    REFERENCES public.knowledge_documents(id) ON DELETE SET NULL,
  CONSTRAINT roadmap_nodes_group_id_fkey FOREIGN KEY (group_id)
    REFERENCES public.course_groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS roadmap_nodes_group_sequence_idx
  ON public.roadmap_nodes (group_id, sequence_order);

CREATE INDEX IF NOT EXISTS roadmap_nodes_document_sequence_idx
  ON public.roadmap_nodes (document_id, sequence_order);

-- 2.6. PUBLIC.TASKS
CREATE TABLE IF NOT EXISTS public.tasks (
  id character varying NOT NULL,
  node_id character varying NOT NULL,
  task_type character varying NOT NULL
    CHECK (task_type::text = ANY (ARRAY['theory'::character varying, 'quiz'::character varying, 'coding'::character varying]::text[])),
  title character varying NOT NULL,
  description text NOT NULL,
  sequence_order integer NOT NULL DEFAULT 1,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tasks_pkey PRIMARY KEY (id),
  CONSTRAINT tasks_node_id_fkey FOREIGN KEY (node_id)
    REFERENCES public.roadmap_nodes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS tasks_node_sequence_idx
  ON public.tasks (node_id, sequence_order);

-- 2.7. PUBLIC.USER_PROGRESS
CREATE TABLE IF NOT EXISTS public.user_progress (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  roadmap_flow_state character varying NOT NULL DEFAULT 'ready'::character varying,
  completed_tasks jsonb NOT NULL DEFAULT '{}'::jsonb,
  quiz_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  code_drafts jsonb NOT NULL DEFAULT '{}'::jsonb,
  hints_remaining jsonb NOT NULL DEFAULT '{"default": 3}'::jsonb,
  tutor_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_progress_pkey PRIMARY KEY (id),
  CONSTRAINT user_progress_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE
);

-- 2.8. PUBLIC.CODE_SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.code_submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  task_id character varying NOT NULL,
  action_type character varying NOT NULL DEFAULT 'submit'::character varying
    CHECK (action_type::text = ANY (ARRAY['run'::character varying, 'submit'::character varying]::text[])),
  status character varying NOT NULL
    CHECK (status::text = ANY (ARRAY['success'::character varying, 'failed'::character varying, 'compilation_error'::character varying, 'timeout'::character varying]::text[])),
  code text NOT NULL,
  language character varying NOT NULL DEFAULT 'C++'::character varying,
  passed_test_cases integer NOT NULL DEFAULT 0,
  total_test_cases integer NOT NULL DEFAULT 0,
  runtime_ms integer NOT NULL DEFAULT 0,
  memory_mb character varying,
  stdout text,
  error_details jsonb,
  test_case_results jsonb DEFAULT '[]'::jsonb,
  submitted_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT code_submissions_pkey PRIMARY KEY (id),
  CONSTRAINT code_submissions_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT code_submissions_task_id_fkey FOREIGN KEY (task_id)
    REFERENCES public.tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS code_submissions_user_task_submitted_idx
  ON public.code_submissions (user_id, task_id, submitted_at DESC);

-- 2.9. PUBLIC.USER_ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS public.user_achievements (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  achievement_id text NOT NULL,
  unlocked_at timestamp with time zone DEFAULT now(),
  CONSTRAINT user_achievements_pkey PRIMARY KEY (id),
  CONSTRAINT user_achievements_user_achievement_uq UNIQUE (user_id, achievement_id)
);

CREATE INDEX IF NOT EXISTS user_achievements_user_id_idx
  ON public.user_achievements (user_id);

-- ============================================================================
-- 3. TRIGGERS FOR AUTO-UPDATING UPDATED_AT
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_set_updated_at ON public.users;
CREATE TRIGGER trg_users_set_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_course_groups_set_updated_at ON public.course_groups;
CREATE TRIGGER trg_course_groups_set_updated_at
BEFORE UPDATE ON public.course_groups
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_progress_set_updated_at ON public.user_progress;
CREATE TRIGGER trg_user_progress_set_updated_at
BEFORE UPDATE ON public.user_progress
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. VECTOR SEARCH RPC FUNCTIONS (pgvector)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.match_group_chunks(
  p_group_id uuid,
  p_query_embedding vector(1024),
  p_match_threshold double precision DEFAULT 0.35,
  p_match_count integer DEFAULT 20,
  p_node_id text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  file_hash character varying,
  page_number integer,
  chunk_index integer,
  content text,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    dc.id,
    dc.file_hash,
    dc.page_number,
    dc.chunk_index,
    dc.content,
    1 - (dc.embedding <=> p_query_embedding) AS similarity
  FROM public.document_chunks dc
  WHERE dc.embedding IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.knowledge_documents kd
      WHERE kd.group_id = p_group_id
        AND kd.file_hash = dc.file_hash
        AND (
          p_node_id IS NULL
          OR cardinality(kd.pinned_node_ids) = 0
          OR p_node_id = ANY(kd.pinned_node_ids)
        )
    )
    AND 1 - (dc.embedding <=> p_query_embedding) >= p_match_threshold
  ORDER BY dc.embedding <=> p_query_embedding
  LIMIT GREATEST(1, p_match_count);
$$;

CREATE OR REPLACE FUNCTION public.match_reusable_syllabus_group(
  p_outline_embedding vector(1024),
  p_match_threshold double precision DEFAULT 0.94,
  p_match_count integer DEFAULT 3
)
RETURNS TABLE (
  id uuid,
  group_id uuid,
  name character varying,
  source_syllabus_hash character varying,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    cg.id,
    cg.id AS group_id,
    cg.name,
    cg.source_syllabus_hash,
    1 - (cg.outline_embedding <=> p_outline_embedding) AS similarity
  FROM public.course_groups cg
  WHERE cg.is_reusable = true
    AND cg.outline_embedding IS NOT NULL
    AND 1 - (cg.outline_embedding <=> p_outline_embedding) >= p_match_threshold
  ORDER BY cg.outline_embedding <=> p_outline_embedding
  LIMIT GREATEST(1, p_match_count);
$$;

-- ============================================================================
-- 5. SECURITY: COLUMN PRIVILEGES & ROW LEVEL SECURITY (RLS)
-- ============================================================================
-- Note: FastAPI connects using SUPABASE_SERVICE_ROLE_KEY which bypasses RLS.
-- Direct anon/authenticated table access is locked down below so sensitive
-- columns (password_hash, hidden quiz answers, hidden test cases) stay safe.

REVOKE ALL ON TABLE public.users FROM anon, authenticated;
GRANT SELECT (
  id,
  email,
  full_name,
  role,
  account_type,
  hint_tokens,
  roadmap_onboarding_completed,
  workspace_onboarding_completed,
  created_at,
  updated_at
)
  ON TABLE public.users TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.course_groups,
  public.knowledge_documents,
  public.document_chunks,
  public.roadmap_nodes,
  public.tasks,
  public.user_progress,
  public.code_submissions,
  public.user_achievements
FROM anon, authenticated;

ALTER TABLE public.users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_groups       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roadmap_nodes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_progress       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.code_submissions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_achievements   ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS "user_achievements_select_own" ON public.user_achievements;
CREATE POLICY "user_achievements_select_own"
  ON public.user_achievements
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id);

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
