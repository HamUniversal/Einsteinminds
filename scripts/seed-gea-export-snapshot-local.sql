-- CI-only non-empty GEA snapshot fixtures. This file is invoked exclusively
-- by scripts/test-tenant-authority-supabase-local.mjs against a loopback DB.
-- Auth subjects and all inserted records are synthetic and are discarded with
-- the disposable local Supabase stack.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO private.learning_principal_refs(auth_user_id,status)
VALUES (:'owner_a_id'::uuid,'active')
ON CONFLICT (auth_user_id) DO UPDATE SET status='active';
INSERT INTO private.learning_principal_refs(auth_user_id,status)
VALUES (:'owner_b_id'::uuid,'active')
ON CONFLICT (auth_user_id) DO UPDATE SET status='active';

SELECT principal_ref AS owner_a_principal_ref
FROM private.learning_principal_refs WHERE auth_user_id=:'owner_a_id'::uuid
\gset
SELECT principal_ref AS owner_b_principal_ref
FROM private.learning_principal_refs WHERE auth_user_id=:'owner_b_id'::uuid
\gset

-- Owner B receives a pending synthetic learner grant. It is present in the
-- owner's export but does not grant live access or enable collection.
INSERT INTO private.tenant_role_grants(
  principal_ref,tenant_ref,role_key,scope_type,resource_refs,capabilities,
  status,issuer_ref,verification_status,policy_version,idempotency_key,expires_at
) VALUES (
  :'owner_b_principal_ref',:'tenant_ref','learner','learner',
  ARRAY['learner-scope:local-snapshot-owner-b'],
  ARRAY['learning.evidence.read.self'],
  'pending_verification','operator:local-export-fixture','pending','1.0.0',
  gen_random_uuid(),clock_timestamp()+interval '1 hour'
);

-- One relationship is visible from each linked owner's perspective, with the
-- row projected using the requesting account's position only.
INSERT INTO private.learner_relationships(
  principal_ref,learner_ref,tenant_ref,relationship_type,status,jurisdiction,
  verification_status,policy_version,valid_from,expires_at
) VALUES (
  :'owner_a_principal_ref',:'owner_b_principal_ref',:'tenant_ref',
  'support_person_for','pending_verification','US-CA','pending','1.0.0',
  clock_timestamp(),clock_timestamp()+interval '1 hour'
);

-- Collection consent precedes the synthetic evidence and assessment rows.
INSERT INTO public.learning_record_consent_events(
  user_id,actor_user_id,actor_type,decision,purpose,consent_policy_version,
  notice_sha256,eligibility_policy_version,eligibility_reference_id,idempotency_key
) VALUES (
  :'owner_a_id'::uuid,:'owner_a_id'::uuid,'self','granted',
  'longitudinal_learning_evidence','r42-learning-record-v1',repeat('a',64),
  'r42-eligibility-v1',gen_random_uuid(),gen_random_uuid()
) RETURNING id AS owner_a_consent_id \gset
INSERT INTO public.learning_record_consent_events(
  user_id,actor_user_id,actor_type,decision,purpose,consent_policy_version,
  notice_sha256,eligibility_policy_version,eligibility_reference_id,idempotency_key
) VALUES (
  :'owner_b_id'::uuid,:'owner_b_id'::uuid,'self','granted',
  'longitudinal_learning_evidence','r42-learning-record-v1',repeat('b',64),
  'r42-eligibility-v1',gen_random_uuid(),gen_random_uuid()
) RETURNING id AS owner_b_consent_id \gset

INSERT INTO public.learning_assessment_sessions(
  user_id,thread_id,assessment_id,consent_event_id,subject_area,concept_key,
  concept,question_sha256,assessment_key,context_key,support_seen,status
) VALUES (
  :'owner_a_id'::uuid,'snapshot-owner-a-thread',gen_random_uuid(),:'owner_a_consent_id'::uuid,
  'mathematics','fractions.equivalence','Equivalent fractions',repeat('c',64),
  repeat('d',64),repeat('e',64),false,'completed'
);
INSERT INTO public.learning_assessment_sessions(
  user_id,thread_id,assessment_id,consent_event_id,subject_area,concept_key,
  concept,question_sha256,assessment_key,context_key,support_seen,status
) VALUES (
  :'owner_b_id'::uuid,'snapshot-owner-b-thread',gen_random_uuid(),:'owner_b_consent_id'::uuid,
  'mathematics','fractions.comparison','Comparing fractions',repeat('f',64),
  repeat('1',64),repeat('2',64),false,'completed'
);

INSERT INTO public.learning_evidence_events(
  user_id,consent_event_id,thread_id,subject_area,concept_key,concept,event_type,
  outcome,independence,independence_basis,support_level,assessment_key,attempt_key,
  source,evidence_note
) VALUES (
  :'owner_a_id'::uuid,:'owner_a_consent_id'::uuid,'snapshot-owner-a-thread',
  'mathematics','fractions.equivalence','Equivalent fractions','check_assessed',
  'correct','unknown','unknown','unknown','assessment:owner-a','attempt:owner-a',
  'tutor_check','snapshot-owner-a-marker'
) RETURNING id AS owner_a_event_id \gset
INSERT INTO public.learning_evidence_events(
  user_id,consent_event_id,thread_id,subject_area,concept_key,concept,event_type,
  outcome,independence,independence_basis,support_level,assessment_key,attempt_key,
  source,evidence_note
) VALUES (
  :'owner_b_id'::uuid,:'owner_b_consent_id'::uuid,'snapshot-owner-b-thread',
  'mathematics','fractions.comparison','Comparing fractions','check_assessed',
  'partial','unknown','unknown','unknown','assessment:owner-b','attempt:owner-b',
  'tutor_check','snapshot-owner-b-marker'
) RETURNING id AS owner_b_event_id \gset

INSERT INTO private.learning_evidence_disclosure_events(
  user_id,tenant_ref,actor_user_id,actor_type,decision,purpose_id,
  source_policy_ref,policy_version,notice_sha256,idempotency_key
) VALUES
  (:'owner_a_id'::uuid,:'tenant_ref',:'owner_a_id'::uuid,'self','granted',
   'institutional-learning-evidence-disclosure','policy:local-export-owner-a','1.0.0',repeat('3',64),gen_random_uuid()),
  (:'owner_b_id'::uuid,:'tenant_ref',:'owner_b_id'::uuid,'self','granted',
   'institutional-learning-evidence-disclosure','policy:local-export-owner-b','1.0.0',repeat('4',64),gen_random_uuid());

INSERT INTO private.learning_evidence_identity_refs(
  auth_user_id,tenant_ref,purpose_id,learner_ref,key_version,created_by_ref
) VALUES
  (:'owner_a_id'::uuid,:'tenant_ref','universal-learning-evidence','evidence-learner:local-owner-a','key-version:ci-v1','operator:local-export-fixture'),
  (:'owner_b_id'::uuid,:'tenant_ref','universal-learning-evidence','evidence-learner:local-owner-b','key-version:ci-v1','operator:local-export-fixture');

INSERT INTO private.learning_evidence_tenant_event_refs(user_id,tenant_ref,source_event_id)
VALUES
  (:'owner_a_id'::uuid,:'tenant_ref',:'owner_a_event_id'::uuid),
  (:'owner_b_id'::uuid,:'tenant_ref',:'owner_b_event_id'::uuid);

INSERT INTO private.learning_evidence_tutor_policy_provenance(
  event_id,user_id,policy_version,policy_ref,execution_ref
) VALUES
  (:'owner_a_event_id'::uuid,:'owner_a_id'::uuid,'1.0.0','policy:local-owner-a','execution:local-owner-a'),
  (:'owner_b_event_id'::uuid,:'owner_b_id'::uuid,'1.0.0','policy:local-owner-b','execution:local-owner-b');

COMMIT;
