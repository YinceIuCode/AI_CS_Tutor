-- Standardized PostgreSQL / Supabase Schema for OffByOne - AI CS Tutor
-- Table creation order, constraints, indexes, and triggers are valid for direct execution.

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
-- 2. PUBLIC.KNOWLEDGE_DOCUMENTS
-- ====================================================================
CREATE TABLE public.knowledge_documents (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name character varying NOT NULL,
  file_url text,
  file_size character varying,
  status character varying NOT NULL DEFAULT 'indexed'::character varying,
  chunks_count integer NOT NULL DEFAULT 48,
  indexed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT knowledge_documents_pkey PRIMARY KEY (id),
  CONSTRAINT knowledge_documents_status_check CHECK (status IN ('indexed', 'processing', 'error'))
);

-- ====================================================================
-- 3. PUBLIC.ROADMAP_NODES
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
  CONSTRAINT roadmap_nodes_pkey PRIMARY KEY (id),
  CONSTRAINT roadmap_nodes_document_id_fkey FOREIGN KEY (document_id)
    REFERENCES public.knowledge_documents(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS roadmap_nodes_document_sequence_idx
  ON public.roadmap_nodes (document_id, sequence_order);

-- ====================================================================
-- 4. PUBLIC.TASKS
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
-- 5. PUBLIC.USER_PROGRESS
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
-- 6. PUBLIC.CODE_SUBMISSIONS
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
  CONSTRAINT code_submissions_action_type_check CHECK (action_type IN ('run', 'submit')),
  CONSTRAINT code_submissions_status_check CHECK (status IN ('success', 'failed', 'compilation_error', 'timeout')),
  CONSTRAINT code_submissions_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT code_submissions_task_id_fkey FOREIGN KEY (task_id)
    REFERENCES public.tasks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS code_submissions_user_task_submitted_idx
  ON public.code_submissions (user_id, task_id, submitted_at DESC);

-- ====================================================================
-- 7. TRIGGERS FOR AUTO-UPDATING UPDATED_AT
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