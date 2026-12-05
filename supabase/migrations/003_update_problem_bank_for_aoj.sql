-- ============================================================================
-- OffByOne (AI_CS_Tutor) — Update problem_bank for Aizu Online Judge (AOJ)
-- Migration: 003_update_problem_bank_for_aoj.sql
--
-- Run this migration in Supabase SQL Editor before syncing AOJ problems.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.problem_bank (
  id character varying NOT NULL,
  topic_slug character varying NOT NULL,
  topic_label character varying NOT NULL,
  difficulty character varying NOT NULL DEFAULT 'Easy'::character varying
    CHECK (difficulty::text = ANY (ARRAY['Easy'::text, 'Medium'::text, 'Hard'::text])),
  title character varying NOT NULL,
  source character varying NOT NULL DEFAULT 'aoj'::character varying,
  source_url text,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT problem_bank_pkey PRIMARY KEY (id)
);

ALTER TABLE public.problem_bank
  ALTER COLUMN source SET DEFAULT 'aoj'::character varying;

ALTER TABLE public.problem_bank
  ADD COLUMN IF NOT EXISTS course_code character varying NOT NULL DEFAULT 'ALDS1'::character varying,
  ADD COLUMN IF NOT EXISTS solution_code text,
  ADD COLUMN IF NOT EXISTS solution_language character varying DEFAULT 'C++'::character varying,
  ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_problem_bank_topic_slug ON public.problem_bank (topic_slug);
CREATE INDEX IF NOT EXISTS idx_problem_bank_course_code ON public.problem_bank (course_code);
CREATE INDEX IF NOT EXISTS idx_problem_bank_source ON public.problem_bank (source);
CREATE INDEX IF NOT EXISTS idx_problem_bank_difficulty ON public.problem_bank (difficulty);
