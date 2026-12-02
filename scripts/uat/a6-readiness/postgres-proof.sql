-- Actual PostgreSQL, synthetic identity context, and transaction semantics.
CREATE FUNCTION public.a6_assert_equal(actual jsonb,expected jsonb) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'A6 assertion failed (SQL)'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('a6.actor',:'worker',true),set_config('a6.aal','aal1',true);
SELECT public.a6_assert_equal(to_jsonb(count(*)), '0') FROM public.tasks;
SELECT set_config('a6.aal','aal2',true);
SELECT public.a6_assert_equal(to_jsonb(count(*)), '4') FROM public.tasks;
SELECT public.a6_assert_equal(to_jsonb(has_table_privilege(current_user,'public.tasks','UPDATE')),'false');
SELECT public.a6_assert_equal(to_jsonb(has_function_privilege(current_user,'public.a6_task_command(uuid,text,uuid,text,timestamptz,text,text)','EXECUTE')),'false');
SELECT set_config('a6.actor',:'traveler',true),set_config('a6.aal','aal1',true);
SELECT public.a6_assert_equal(to_jsonb(count(*)), '2') FROM public.a6_my_tasks();
SELECT public.a6_assert_equal(to_jsonb(count(*)), '0') FROM public.tasks;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.a6_assert_equal(public.a6_task_command(:'worker','aal2','40000000-0000-4000-8000-000000000005','CONTEXT'),'{"error":"FORBIDDEN"}');
SELECT public.a6_assert_equal(public.a6_task_command(:'worker','aal2','40000000-0000-4000-8000-000000000002','CONTEXT'),'{"error":"FORBIDDEN"}');
SELECT public.a6_assert_equal(public.a6_task_command(:'worker','aal2',id,'STATUS',updated_at,'DONE','Synthetic positive')->'ok','true')
  FROM public.tasks WHERE id='40000000-0000-4000-8000-000000000001';
SELECT public.a6_assert_equal(to_jsonb(count(*)), '1') FROM public.workflow_events WHERE metadata->>'decision_note'='Synthetic positive';
DO $$
DECLARE t public.tasks%ROWTYPE;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id='40000000-0000-4000-8000-000000000006';
  BEGIN
    PERFORM public.a6_task_command('50000000-0000-4000-8000-000000000001','aal2',t.id,'STATUS',t.updated_at,'DONE','Synthetic audit rollback');
    RAISE EXCEPTION 'Expected audit failure' USING ERRCODE='A6001';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'fixture audit failure' THEN RAISE; END IF;
  END;
  PERFORM public.a6_assert_equal(to_jsonb(status),'"OPEN"') FROM public.tasks WHERE id=t.id;
END
$$;
UPDATE public.role_grants SET revoked_at=clock_timestamp() WHERE id='30000000-0000-4000-8000-000000000001';
SELECT public.a6_assert_equal(public.a6_task_command(:'worker','aal2','40000000-0000-4000-8000-000000000001','CONTEXT'),'{"error":"FORBIDDEN"}');
RESET ROLE;
ROLLBACK;
\echo A6 PostgreSQL candidate assertions completed
