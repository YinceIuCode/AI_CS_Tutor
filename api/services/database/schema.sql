-- Consolidated PostgreSQL / Supabase schema for OffByOne - AI CS Tutor.
--
-- This is the authoritative schema for a fresh database.  It combines the
-- original six-table schema with the additive 0002 migration
-- (course_groups, document_chunks, optional metadata columns and grounding
-- fields).  The historical scripts are kept under ./archive/ for reference.
--
-- For an existing deployment, do not run this file as-is.  Follow
-- docs/database/migrations.md and apply the archived additive migration only
-- after checking compatibility.
--
-- Table creation order follows foreign-key dependencies:
--   users
--   course_groups
--   knowledge_documents
--   document_chunks
--   roadmap_nodes
--   tasks
--   user_progress
--   code_submissions
--   trigger function and triggers

-- ====================================================================
-- 1. PUBLIC.USERS
-- ====================================================================
CREATE TABLE public.users (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email character varying NOT NULL UNIQUE,
  full_name character varying NOT NULL,
  password_hash character varying,
  role character varying NOT NULL DEFAULT 'student'::character varying,
  account_type character varying NOT NULL DEFAULT 'registered'::character varying,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT users_pkey PRIMARY KEY (id),
  CONSTRAINT users_role_check CHECK (role IN ('student', 'tutor', 'admin')),
  CONSTRAINT users_account_type_check CHECK (account_type IN ('registered', 'guest'))
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq
  ON public.users (lower(email));

-- ====================================================================
-- 2. PUBLIC.COURSE_GROUPS (reusable syllabus/course containers)
-- ====================================================================
CREATE TABLE public.course_groups (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL,
  description text,
  source_syllabus_hash character varying(64),
  is_reusable boolean NOT NULL DEFAULT true,
  user_id uuid,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT course_groups_pkey PRIMARY KEY (id),
  CONSTRAINT course_groups_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS course_groups_syllabus_hash_idx
  ON public.course_groups (source_syllabus_hash);

-- ====================================================================
-- 3. PUBLIC.KNOWLEDGE_DOCUMENTS
-- ====================================================================
CREATE TABLE public.knowledge_documents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL,
  file_url text,
  file_size character varying,
  status character varying NOT NULL DEFAULT 'indexed'::character varying,
  chunks_count integer NOT NULL DEFAULT 0,
  indexed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  content_hash character varying(64),
  page_count integer NOT NULL DEFAULT 0,
  ocr_used boolean NOT NULL DEFAULT false,
  course_group_id uuid,
  CONSTRAINT knowledge_documents_pkey PRIMARY KEY (id),
  CONSTRAINT knowledge_documents_status_check
    CHECK (status IN ('indexed', 'processing', 'error')),
  CONSTRAINT knowledge_documents_course_group_id_fkey FOREIGN KEY (course_group_id)
    REFERENCES public.course_groups(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS knowledge_documents_content_hash_uq
  ON public.knowledge_documents (content_hash)
  WHERE content_hash IS NOT NULL;

-- ====================================================================
-- 4. PUBLIC.DOCUMENT_CHUNKS (RAG text chunks; embeddings are optional)
-- ====================================================================
CREATE TABLE public.document_chunks (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  chunk_index integer NOT NULL,
  page_number integer,
  content text NOT NULL,
  token_count integer NOT NULL DEFAULT 0,
  embedding jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT document_chunks_pkey PRIMARY KEY (id),
  CONSTRAINT document_chunks_document_id_fkey FOREIGN KEY (document_id)
    REFERENCES public.knowledge_documents(id) ON DELETE CASCADE,
  CONSTRAINT document_chunks_document_chunk_uq UNIQUE (document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS document_chunks_document_page_idx
  ON public.document_chunks (document_id, page_number);

-- ====================================================================
-- 5. PUBLIC.ROADMAP_NODES
-- ====================================================================
CREATE TABLE public.roadmap_nodes (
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
  course_group_id uuid,
  grounding_status character varying NOT NULL DEFAULT 'grounded'::character varying,
  retrieval_query text,
  outline_embedding jsonb,
  CONSTRAINT roadmap_nodes_pkey PRIMARY KEY (id),
  CONSTRAINT roadmap_nodes_document_id_fkey FOREIGN KEY (document_id)
    REFERENCES public.knowledge_documents(id) ON DELETE SET NULL,
  CONSTRAINT roadmap_nodes_course_group_id_fkey FOREIGN KEY (course_group_id)
    REFERENCES public.course_groups(id) ON DELETE SET NULL,
  CONSTRAINT roadmap_nodes_grounding_status_check
    CHECK (grounding_status IN ('grounded', 'partial', 'ungrounded'))
);

CREATE INDEX IF NOT EXISTS roadmap_nodes_document_sequence_idx
  ON public.roadmap_nodes (document_id, sequence_order);

-- ====================================================================
-- 6. PUBLIC.TASKS
-- ====================================================================
CREATE TABLE public.tasks (
  id character varying NOT NULL,
  node_id character varying NOT NULL,
  task_type character varying NOT NULL,
  title character varying NOT NULL,
  description text NOT NULL,
  sequence_order integer NOT NULL DEFAULT 1,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tasks_pkey PRIMARY KEY (id),
  CONSTRAINT tasks_task_type_check CHECK (task_type IN ('theory', 'quiz', 'coding')),
  CONSTRAINT tasks_node_id_fkey FOREIGN KEY (node_id)
    REFERENCES public.roadmap_nodes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS tasks_node_sequence_idx
  ON public.tasks (node_id, sequence_order);

-- ====================================================================
-- 7. PUBLIC.USER_PROGRESS
-- ====================================================================
CREATE TABLE public.user_progress (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  roadmap_flow_state character varying NOT NULL DEFAULT 'ready'::character varying,
  completed_tasks jsonb NOT NULL DEFAULT '{}'::jsonb,
  quiz_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  code_drafts jsonb NOT NULL DEFAULT '{}'::jsonb,
  hints_remaining jsonb NOT NULL DEFAULT '{"default": 3}'::jsonb,
  updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_progress_pkey PRIMARY KEY (id),
  CONSTRAINT user_progress_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE
);

-- ====================================================================
-- 8. PUBLIC.CODE_SUBMISSIONS
-- ====================================================================
CREATE TABLE public.code_submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  task_id character varying NOT NULL,
  action_type character varying NOT NULL DEFAULT 'submit'::character varying,
  status character varying NOT NULL,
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
  CONSTRAINT code_submissions_action_type_check
    CHECK (action_type IN ('run', 'submit')),
  CONSTRAINT code_submissions_status_check
    CHECK (status IN ('success', 'failed', 'compilation_error', 'timeout')),
  CONSTRAINT code_submissions_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT code_submissions_task_id_fkey FOREIGN KEY (task_id)
    REFERENCES public.tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS code_submissions_user_task_submitted_idx
  ON public.code_submissions (user_id, task_id, submitted_at DESC);

-- ====================================================================
-- 9. TRIGGERS FOR AUTO-UPDATING UPDATED_AT
-- ====================================================================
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

DROP TRIGGER IF EXISTS trg_user_progress_set_updated_at ON public.user_progress;
CREATE TRIGGER trg_user_progress_set_updated_at
BEFORE UPDATE ON public.user_progress
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_course_groups_set_updated_at ON public.course_groups;
CREATE TRIGGER trg_course_groups_set_updated_at
BEFORE UPDATE ON public.course_groups
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();
