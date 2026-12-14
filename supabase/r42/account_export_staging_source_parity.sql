-- Production-derived schema parity for isolated R42 staging.
--
-- Source-only migration input. This file is NOT to be run against production.
-- It creates only the seven currently absent public tables needed by the
-- account-export adapter and their exact FK catalogue parents.
--
-- Before applying to hosted R42 staging, verify every target relation below
-- is absent and review the resulting catalog diff. No catalogue rows are
-- copied; resources and categories are created empty.
--
-- Access model follows the observed production grants and RLS policies:
--   * resources/categories: public SELECT; authenticated writes restricted
--     to app_metadata.role admin/catalogue_editor; service_role full table ACL.
--   * institutional requests: authenticated owner SELECT/INSERT only;
--     service_role full table ACL.
--   * provider/contribution sources: no browser ACL or policies;
--     service_role full table ACL.
--
-- The private Ask-usage table and its server-only function are provisioned
-- separately and private remains unexposed.

CREATE TABLE public.resource_categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resource_categories_pkey PRIMARY KEY (id),
  CONSTRAINT resource_categories_slug_check CHECK (slug ~ '^[a-z0-9-]{2,64}$'::text),
  CONSTRAINT resource_categories_slug_key UNIQUE (slug)
);

CREATE TABLE public.resources (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  canonical_url text NOT NULL,
  official_domain text NOT NULL,
  name text NOT NULL,
  resource_type text NOT NULL DEFAULT 'website'::text,
  directory_description text NOT NULL DEFAULT ''::text,
  provider_introduction text,
  intro_status text NOT NULL DEFAULT 'not_captured'::text,
  intro_source_url text,
  intro_language text,
  intro_retrieved_at timestamptz,
  original_language text,
  supported_languages text[] NOT NULL DEFAULT '{}'::text[],
  country_or_region text,
  cost_model text NOT NULL DEFAULT 'unknown'::text,
  pricing_url text,
  accessibility_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  licensing_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  privacy_url text,
  evidence_status text NOT NULL DEFAULT 'not_reviewed'::text,
  source_status text NOT NULL DEFAULT 'catalogue_entry'::text,
  editorial_status text NOT NULL DEFAULT 'not_reviewed'::text,
  learning_stages text[] NOT NULL DEFAULT '{}'::text[],
  learning_stage_evidence_url text,
  learning_stage_reviewed_at timestamptz,
  is_published boolean NOT NULL DEFAULT true,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz,
  last_successful_link_check timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  search_document tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'simple'::regconfig,
      ((((((COALESCE(name, ''::text) || ' '::text)
        || COALESCE(directory_description, ''::text)) || ' '::text)
        || COALESCE(provider_introduction, ''::text)) || ' '::text)
        || COALESCE(official_domain, ''::text))
    )
  ) STORED,
  CONSTRAINT resources_pkey PRIMARY KEY (id),
  CONSTRAINT resources_canonical_url_check CHECK (canonical_url ~ '^https://[^[:space:]]+$'::text),
  CONSTRAINT resources_canonical_url_key UNIQUE (canonical_url),
  CONSTRAINT resources_cost_model_check CHECK (cost_model = ANY (ARRAY['free'::text, 'freemium'::text, 'paid'::text, 'mixed'::text, 'unknown'::text])),
  CONSTRAINT resources_editorial_status_check CHECK (editorial_status = ANY (ARRAY['candidate'::text, 'not_reviewed'::text, 'reviewed'::text, 'rejected'::text])),
  CONSTRAINT resources_evidence_status_check CHECK (evidence_status = ANY (ARRAY['not_reviewed'::text, 'evidence_available'::text, 'independently_reviewed'::text, 'evidence_not_found'::text])),
  CONSTRAINT resources_intro_status_check CHECK (intro_status = ANY (ARRAY['not_captured'::text, 'official_meta'::text, 'official_api'::text, 'provider_supplied'::text, 'attributed_excerpt'::text, 'unavailable'::text])),
  CONSTRAINT resources_learning_stages_valid CHECK (learning_stages <@ ARRAY['pre_k'::text, 'kindergarten'::text, 'primary'::text, 'middle'::text, 'secondary'::text, 'vocational'::text, 'undergraduate'::text, 'graduate'::text, 'doctoral'::text, 'professional'::text, 'entrepreneur'::text, 'lifelong'::text]),
  CONSTRAINT resources_resource_type_check CHECK (resource_type = ANY (ARRAY['company'::text, 'organization'::text, 'website'::text, 'application'::text, 'software'::text, 'school'::text, 'college'::text, 'university'::text, 'research_institution'::text, 'library'::text, 'museum'::text, 'course'::text, 'database'::text, 'community'::text, 'professional_organization'::text, 'nonprofit'::text, 'government_service'::text, 'other'::text])),
  CONSTRAINT resources_source_status_check CHECK (source_status = ANY (ARRAY['catalogue_entry'::text, 'official_domain_confirmed'::text, 'provider_identity_confirmed'::text]))
);

CREATE TABLE public.institutional_access_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organization_name text NOT NULL,
  contact_email text NOT NULL,
  contact_role text NOT NULL,
  estimated_seats integer,
  message text NOT NULL DEFAULT ''::text,
  consent_to_contact boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'submitted'::text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institutional_access_requests_pkey PRIMARY KEY (id),
  CONSTRAINT institutional_access_requests_consent_to_contact_check CHECK (consent_to_contact = true),
  CONSTRAINT institutional_access_requests_contact_email_check CHECK (contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'::text AND char_length(contact_email) <= 254),
  CONSTRAINT institutional_access_requests_contact_role_check CHECK (char_length(btrim(contact_role)) >= 2 AND char_length(btrim(contact_role)) <= 120),
  CONSTRAINT institutional_access_requests_estimated_seats_check CHECK (estimated_seats IS NULL OR (estimated_seats >= 1 AND estimated_seats <= 1000000)),
  CONSTRAINT institutional_access_requests_message_check CHECK (char_length(message) <= 2000),
  CONSTRAINT institutional_access_requests_organization_name_check CHECK (char_length(btrim(organization_name)) >= 2 AND char_length(btrim(organization_name)) <= 160),
  CONSTRAINT institutional_access_requests_status_check CHECK (status = ANY (ARRAY['submitted'::text, 'in_review'::text, 'contacted'::text, 'closed'::text])),
  CONSTRAINT institutional_access_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE public.provider_directory_submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  display_name text NOT NULL,
  provider_type text NOT NULL,
  website text,
  biography text NOT NULL DEFAULT ''::text,
  languages text[] NOT NULL DEFAULT '{}'::text[],
  subjects text[] NOT NULL DEFAULT '{}'::text[],
  learning_stages text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'pending'::text,
  note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_directory_submissions_pkey PRIMARY KEY (id),
  CONSTRAINT provider_directory_submissions_biography_check CHECK (char_length(biography) <= 4000),
  CONSTRAINT provider_directory_submissions_display_name_check CHECK (char_length(btrim(display_name)) >= 2 AND char_length(btrim(display_name)) <= 160),
  CONSTRAINT provider_directory_submissions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT provider_directory_submissions_provider_type_check CHECK (provider_type = ANY (ARRAY['mentor'::text, 'educator'::text, 'organization'::text, 'service_provider'::text])),
  CONSTRAINT provider_directory_submissions_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT provider_directory_submissions_status_check CHECK (status = ANY (ARRAY['pending'::text, 'in_review'::text, 'approved'::text, 'needs_changes'::text, 'rejected'::text])),
  CONSTRAINT provider_directory_submissions_website_check CHECK (website IS NULL OR website ~ '^https://[^[:space:]]+$'::text)
);

CREATE TABLE public.resource_contribution_submissions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  contributor_id uuid NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'pending'::text,
  records jsonb NOT NULL,
  record_count integer NOT NULL,
  note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resource_contribution_submissions_pkey PRIMARY KEY (id),
  CONSTRAINT resource_contribution_submissions_contributor_id_fkey FOREIGN KEY (contributor_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT resource_contribution_submissions_name_check CHECK (char_length(btrim(name)) >= 1 AND char_length(btrim(name)) <= 180),
  CONSTRAINT resource_contribution_submissions_record_count_check CHECK (record_count >= 1 AND record_count <= 1500),
  CONSTRAINT resource_contribution_submissions_records_check CHECK (jsonb_typeof(records) = 'array'::text AND jsonb_array_length(records) >= 1 AND jsonb_array_length(records) <= 1500),
  CONSTRAINT resource_contribution_submissions_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT resource_contribution_submissions_status_check CHECK (status = ANY (ARRAY['pending'::text, 'in_review'::text, 'accepted'::text, 'needs_changes'::text, 'rejected'::text, 'undone'::text]))
);

CREATE TABLE public.resource_contribution_items (
  submission_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  category_id uuid NOT NULL,
  created_resource boolean NOT NULL DEFAULT false,
  created_category_link boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resource_contribution_items_pkey PRIMARY KEY (submission_id, resource_id, category_id),
  CONSTRAINT resource_contribution_items_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.resource_categories(id) ON DELETE CASCADE,
  CONSTRAINT resource_contribution_items_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.resources(id) ON DELETE CASCADE,
  CONSTRAINT resource_contribution_items_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.resource_contribution_submissions(id) ON DELETE CASCADE
);

CREATE TABLE public.resource_contribution_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id uuid,
  actor_id uuid,
  action text NOT NULL,
  note text,
  affected_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resource_contribution_audit_action_check CHECK (action = ANY (ARRAY['submitted'::text, 'review_started'::text, 'accepted'::text, 'needs_changes'::text, 'rejected'::text, 'undo'::text])),
  CONSTRAINT resource_contribution_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT resource_contribution_audit_affected_count_check CHECK (affected_count >= 0),
  CONSTRAINT resource_contribution_audit_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.resource_contribution_submissions(id) ON DELETE SET NULL
);

CREATE INDEX resources_domain_idx ON public.resources USING btree (official_domain);
CREATE INDEX resources_learning_stages_gin ON public.resources USING gin (learning_stages);
CREATE INDEX resources_published_idx ON public.resources USING btree (is_published, name);
CREATE INDEX resources_search_gin ON public.resources USING gin (search_document);
CREATE INDEX institutional_access_requests_user_created_idx ON public.institutional_access_requests USING btree (user_id, created_at DESC);
CREATE INDEX resource_contribution_submissions_contributor_created_idx ON public.resource_contribution_submissions USING btree (contributor_id, created_at DESC);
CREATE INDEX resource_contribution_submissions_status_created_idx ON public.resource_contribution_submissions USING btree (status, created_at);

ALTER TABLE public.resource_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_directory_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_contribution_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_contribution_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_contribution_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Catalog admins delete categories"
  ON public.resource_categories FOR DELETE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Catalog admins insert categories"
  ON public.resource_categories FOR INSERT TO authenticated
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Catalog admins update categories"
  ON public.resource_categories FOR UPDATE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']))
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Public can read active resource categories"
  ON public.resource_categories FOR SELECT TO anon, authenticated
  USING (is_active);

CREATE POLICY "Catalog admins delete resources"
  ON public.resources FOR DELETE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Catalog admins insert resources"
  ON public.resources FOR INSERT TO authenticated
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Catalog admins update resources"
  ON public.resources FOR UPDATE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']))
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']));
CREATE POLICY "Public and catalog admins read resources"
  ON public.resources FOR SELECT TO anon, authenticated
  USING (
    is_published OR
    (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = ANY (ARRAY['admin','catalogue_editor']))
  );

CREATE POLICY "Users can read their own institutional requests"
  ON public.institutional_access_requests FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users can submit their own institutional requests"
  ON public.institutional_access_requests FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id AND consent_to_contact = true);

REVOKE ALL ON TABLE
  public.resources, public.resource_categories,
  public.institutional_access_requests, public.provider_directory_submissions,
  public.resource_contribution_submissions, public.resource_contribution_items,
  public.resource_contribution_audit
FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.resources, public.resource_categories TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.resources, public.resource_categories TO authenticated;
GRANT ALL ON TABLE public.resources, public.resource_categories TO service_role;
GRANT SELECT, INSERT ON TABLE public.institutional_access_requests TO authenticated;
GRANT ALL ON TABLE public.institutional_access_requests TO service_role;
GRANT ALL ON TABLE
  public.provider_directory_submissions,
  public.resource_contribution_submissions,
  public.resource_contribution_items,
  public.resource_contribution_audit
TO service_role;
REVOKE ALL ON SEQUENCE
  public.resource_contribution_audit_id_seq
FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE, SELECT, UPDATE ON SEQUENCE
  public.resource_contribution_audit_id_seq
TO service_role;
