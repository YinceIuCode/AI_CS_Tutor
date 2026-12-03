-- Additive migration for existing OffByOne deployments that still have the
-- original six tables.  Safe to run once on Supabase/PostgreSQL.

-- Reusable course/syllabus containers.
CREATE TABLE IF NOT EXISTS public.course_groups (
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

-- Optional document metadata used for deduplication and OCR reporting.
ALTER TABLE public.knowledge_documents
  ADD COLUMN IF NOT EXISTS content_hash character varying(64),
  ADD COLUMN IF NOT EXISTS page_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ocr_used boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS course_group_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS knowledge_documents_content_hash_uq
  ON public.knowledge_documents (content_hash)
  WHERE content_hash IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'knowledge_documents_course_group_id_fkey'
  ) THEN
    ALTER TABLE public.knowledge_documents
      ADD CONSTRAINT knowledge_documents_course_group_id_fkey
      FOREIGN KEY (course_group_id) REFERENCES public.course_groups(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

-- RAG chunks.  ``embedding`` is JSONB for portability; migrate to pgvector later.
CREATE TABLE IF NOT EXISTS public.document_chunks (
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

-- Optional roadmap grounding metadata.
ALTER TABLE public.roadmap_nodes
  ADD COLUMN IF NOT EXISTS course_group_id uuid,
  ADD COLUMN IF NOT EXISTS grounding_status character varying NOT NULL DEFAULT 'grounded',
  ADD COLUMN IF NOT EXISTS retrieval_query text,
  ADD COLUMN IF NOT EXISTS outline_embedding jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'roadmap_nodes_course_group_id_fkey'
  ) THEN
    ALTER TABLE public.roadmap_nodes
      ADD CONSTRAINT roadmap_nodes_course_group_id_fkey
      FOREIGN KEY (course_group_id) REFERENCES public.course_groups(id)
      ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'roadmap_nodes_grounding_status_check'
  ) THEN
    ALTER TABLE public.roadmap_nodes
      ADD CONSTRAINT roadmap_nodes_grounding_status_check
      CHECK (grounding_status IN ('grounded', 'partial', 'ungrounded'));
  END IF;
END;
$$;

-- Keep updated_at fresh for course_groups.
DROP TRIGGER IF EXISTS trg_course_groups_set_updated_at ON public.course_groups;
CREATE TRIGGER trg_course_groups_set_updated_at
BEFORE UPDATE ON public.course_groups
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();
