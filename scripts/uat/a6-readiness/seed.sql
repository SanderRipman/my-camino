-- Fixture-only IDs supplied by the disposable Auth server.
INSERT INTO public.participants(id,organization_id,user_id) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',:'traveler'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',:'other');
INSERT INTO public.staff_profiles(user_id,organization_id) VALUES
 (:'worker','20000000-0000-4000-8000-000000000001'),
 (:'outsider','20000000-0000-4000-8000-000000000002');
INSERT INTO public.role_permissions VALUES ('via_owner','manage_tasks'),('ser_lead','manage_ser_tasks');
INSERT INTO public.role_grants(id,organization_id,user_id,role_code,participant_id,valid_from) VALUES
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',:'worker','via_owner','10000000-0000-4000-8000-000000000001',clock_timestamp()-interval '1 day'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002',:'outsider','via_owner','10000000-0000-4000-8000-000000000002',clock_timestamp()-interval '1 day');
INSERT INTO a6_task_private.task_rules(workflow_key,capability,queue_read,participant_label,attestation_version) VALUES
 ('via_go_review','manage_tasks',true,NULL,NULL),
 ('participant_via_start','manage_tasks',false,'Ditt VÍA-veikart',NULL),
 ('ser_test_critical','manage_ser_tasks',false,NULL,'a6-example');
INSERT INTO public.tasks(id,organization_id,participant_id,title,description,assignee_user_id,severity,audience,task_type,workflow_key)
VALUES
 ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture review','Staff only',:'worker','RED','STAFF','VIA','via_go_review'),
 ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Queue fixture','Staff only',NULL,'GREEN','STAFF','VIA','via_go_review'),
 ('40000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Own synthetic row','Never projected',:'traveler','GREEN','PARTICIPANT','VIA','participant_via_start'),
 ('40000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Both synthetic row','Never projected',:'worker','GREEN','BOTH','VIA','participant_via_start'),
 ('40000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Other tenant','Staff only',:'worker','GREEN','STAFF','VIA','via_go_review'),
 ('40000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Rollback fixture','Staff only',:'worker','RED','STAFF','VIA','via_go_review'),
 ('40000000-0000-4000-8000-000000000007','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Unclassified','Staff only',:'worker','GREEN','STAFF','TEST','unclassified');
CREATE FUNCTION public.a6_fixture_fail_audit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.metadata->>'decision_note'='Synthetic audit rollback' THEN RAISE EXCEPTION 'fixture audit failure'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER a6_fixture_fail_audit BEFORE INSERT ON public.workflow_events
FOR EACH ROW EXECUTE FUNCTION public.a6_fixture_fail_audit();
