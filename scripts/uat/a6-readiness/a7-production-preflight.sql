-- Read-only release preflight. Metadata only. This is not a deployment script.
BEGIN TRANSACTION READ ONLY;

SELECT item, ready
FROM (VALUES
 ('task_status_type', to_regtype('public.aidme_task_status') IS NOT NULL),
 ('pilot_membership', to_regclass('public.pilot_participants') IS NOT NULL),
 ('role_capability', to_regclass('public.role_permissions') IS NOT NULL),
 ('staff_scoped_key_review', false),
 ('classified_workflows_and_unkeyed_manual_tasks_review', false),
 ('all_service_writers_and_legacy_endpoints_cutover_review', false),
 ('approved_current_attestation_source_review', false),
 ('eleven_forms_scope_matrix_and_staff_history_review', false),
 ('participant_task_projection_clients_review', false)
) AS checks(item,ready);

SELECT table_name, grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name IN ('tasks','workflow_events','staff_profiles')
  AND grantee IN ('anon','authenticated','service_role')
ORDER BY table_name,grantee,privilege_type;

SELECT schemaname,tablename,policyname,permissive,roles,cmd
FROM pg_policies WHERE tablename IN ('tasks','role_grants','staff_profiles','pilot_participants','form_submissions','objects')
  AND schemaname IN ('public','storage')
ORDER BY schemaname,tablename,policyname;

SELECT c.relname AS relation, t.tgname AS constraint_or_trigger, t.tgenabled
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname='public' AND c.relname IN ('tasks','workflow_events')
ORDER BY relation,constraint_or_trigger;

ROLLBACK;
