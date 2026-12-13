\set ON_ERROR_STOP on
insert into private.tenant_authority_operators(
  operator_ref, auth_user_id, status, allowed_actions,
  verification_ref, verified_by_ref, verified_at, expires_at
) values
  ('operator:ci-provisioner', :'provisioner_id'::uuid, 'active',
   array['tenant.provision','tenant.verify']::text[],
   'verification:ci-provisioner', 'issuer:ci-fixture', clock_timestamp(),
   clock_timestamp() + interval '1 day'),
  ('operator:ci-verifier', :'verifier_id'::uuid, 'active',
   array['tenant.verify','tenant.role_grant.issue','tenant.role_grant.revoke']::text[],
   'verification:ci-verifier', 'issuer:ci-fixture', clock_timestamp(),
   clock_timestamp() + interval '1 day');
