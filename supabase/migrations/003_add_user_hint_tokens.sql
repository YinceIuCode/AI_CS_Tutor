-- Add hint_tokens wallet column to public.users
ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS hint_tokens INTEGER NOT NULL DEFAULT 0;
