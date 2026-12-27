-- R42 CI-only pre-migration schema prerequisite.
-- This is NOT one of the 29 recorded production migrations.
-- Production's 2026-12-24 catalog inspection showed public.profiles existed
-- before the recorded migration ledger began; the first Auth ACL migration
-- grants privileges on it. Recreate only its empty schema and owner-scoped
-- RLS boundary for clean-room migration replay. No profile rows are copied.

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_pkey PRIMARY KEY (id),
  CONSTRAINT profiles_id_fkey FOREIGN KEY (id)
    REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT profiles_display_name_length CHECK (
    display_name IS NULL
    OR (
      char_length(btrim(display_name)) >= 1
      AND char_length(btrim(display_name)) <= 80
    )
  )
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.profiles TO service_role;

CREATE POLICY "Users can create their own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY "Users can read their own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY "Users can delete their own profile"
  ON public.profiles FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = id);
