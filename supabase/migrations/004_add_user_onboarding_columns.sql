-- Add onboarding completion flags to public.users
ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS roadmap_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS workspace_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;
