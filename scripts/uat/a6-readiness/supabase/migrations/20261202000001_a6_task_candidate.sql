-- A6 candidate. Promote only after class/projection coverage and privilege review.
CREATE SCHEMA a6_task_private;
REVOKE ALL ON SCHEMA a6_task_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA a6_task_private TO service_role;

CREATE TABLE a6_task_private.task_rules (
  workflow_key text PRIMARY KEY,
  capability text NOT NULL CHECK (capability IN ('manage_tasks','manage_ser_tasks')),
  queue_read boolean NOT NULL DEFAULT false,
  queue_context boolean NOT NULL DEFAULT false,
  delegate_status boolean NOT NULL DEFAULT false,
  participant_label text,
  attestation_version text
);
CREATE TABLE a6_task_private.attestations (
  grant_id uuid NOT NULL REFERENCES public.role_grants(id) ON DELETE CASCADE,
  source_version text NOT NULL, revoked_at timestamptz,
  PRIMARY KEY (grant_id,source_version)
);
REVOKE ALL ON a6_task_private.task_rules,a6_task_private.attestations FROM PUBLIC,anon,authenticated;
GRANT ALL ON a6_task_private.task_rules,a6_task_private.attestations TO service_role;

-- Critical work requires an actual pilot membership independently of grant scope.
CREATE FUNCTION a6_task_private.task_needs_pilot(t public.tasks, capability text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT capability='manage_ser_tasks'
    OR t.task_type IN ('SER_DAILY','SER','SOS','INCIDENT')
    OR coalesce(t.workflow_key ~ '^(ser_|sos:)',false)
$$;
CREATE FUNCTION a6_task_private.pilot_matches(t public.tasks)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pilot_participants m
    JOIN public.pilots pi ON pi.id=m.pilot_id AND pi.organization_id=t.organization_id
    JOIN public.participants part ON part.id=m.participant_id AND part.organization_id=t.organization_id
    WHERE m.pilot_id=t.pilot_id AND m.participant_id=t.participant_id
      AND m.status='ACTIVE' AND pi.status='ACTIVE' AND part.active
  )
$$;
REVOKE ALL ON FUNCTION a6_task_private.task_needs_pilot(public.tasks,text),
  a6_task_private.pilot_matches(public.tasks) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION a6_task_private.task_needs_pilot(public.tasks,text),
  a6_task_private.pilot_matches(public.tasks) TO service_role;

CREATE FUNCTION a6_task_private.staff_matches(t public.tasks, op text, actor uuid, at_time timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT t.audience IN ('STAFF','BOTH') AND EXISTS (
    SELECT 1 FROM a6_task_private.task_rules rule
    JOIN public.role_permissions perm ON perm.capability=rule.capability
    JOIN public.role_grants g ON g.role_code=perm.role_code
    JOIN public.staff_profiles s ON s.user_id=g.user_id AND s.organization_id=g.organization_id AND s.active
    WHERE rule.workflow_key=t.workflow_key AND g.user_id=actor AND g.organization_id=t.organization_id
      AND g.revoked_at IS NULL AND g.valid_from<=at_time AND (g.valid_until IS NULL OR at_time<g.valid_until)
      AND (g.participant_id IS NULL OR g.participant_id=t.participant_id)
      AND (g.pilot_id IS NULL OR g.pilot_id=t.pilot_id)
      AND (NOT a6_task_private.task_needs_pilot(t,rule.capability) OR
        (rule.attestation_version IS NOT NULL AND a6_task_private.pilot_matches(t)))
      AND (g.pilot_id IS NULL OR t.participant_id IS NULL OR a6_task_private.pilot_matches(t))
      AND (rule.attestation_version IS NULL OR EXISTS (
        SELECT 1 FROM a6_task_private.attestations a
        WHERE a.grant_id=g.id AND a.source_version=rule.attestation_version AND a.revoked_at IS NULL
      ))
      AND (t.assignee_user_id=actor OR (CASE op
        WHEN 'SELECT' THEN rule.queue_read WHEN 'CONTEXT' THEN rule.queue_context
        WHEN 'STATUS' THEN rule.delegate_status ELSE false END))
  )
$$;
REVOKE ALL ON FUNCTION a6_task_private.staff_matches(public.tasks,text,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION a6_task_private.staff_matches(public.tasks,text,uuid,timestamptz) TO service_role;

-- Narrow policy helper. It has no explicit actor input and returns one capability decision.
CREATE FUNCTION a6_task_private.can_read_task_row(t public.tasks)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT COALESCE(auth.jwt()->>'aal'='aal2' AND auth.uid() IS NOT NULL AND
    a6_task_private.staff_matches(t,'SELECT',auth.uid(),statement_timestamp()),false)
$$;
REVOKE ALL ON FUNCTION a6_task_private.can_read_task_row(public.tasks) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION a6_task_private.can_read_task_row(public.tasks) TO authenticated;
DROP POLICY IF EXISTS tasks_read ON public.tasks;
DROP POLICY IF EXISTS tasks_staff_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_staff_update ON public.tasks;
-- A restrictive sibling protects even if another permissive SELECT policy is added.
CREATE POLICY a6_tasks_staff_read ON public.tasks FOR SELECT TO authenticated
  USING (a6_task_private.can_read_task_row(tasks));
CREATE POLICY a6_tasks_staff_read_ceiling ON public.tasks AS RESTRICTIVE FOR SELECT TO authenticated
  USING (a6_task_private.can_read_task_row(tasks));
REVOKE ALL ON public.tasks FROM anon, authenticated;
GRANT SELECT ON public.tasks TO authenticated;

-- Fixed projection. Own BOTH and PARTICIPANT use the same reviewed public fields.
CREATE FUNCTION public.a6_my_tasks()
RETURNS TABLE(task_id uuid, state text, label text, due_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT t.id,t.status::text,r.participant_label,t.due_at
  FROM public.tasks t JOIN public.participants p ON p.id=t.participant_id AND p.organization_id=t.organization_id
  JOIN a6_task_private.task_rules r ON r.workflow_key=t.workflow_key
  WHERE auth.uid() IS NOT NULL AND auth.jwt()->>'aal' IN ('aal1','aal2')
    AND p.user_id=auth.uid() AND p.active AND t.audience IN ('PARTICIPANT','BOTH')
    AND r.participant_label IS NOT NULL
    AND (t.pilot_id IS NULL OR EXISTS (
      SELECT 1 FROM public.pilot_participants m
      WHERE m.pilot_id=t.pilot_id AND m.participant_id=p.id AND m.status='ACTIVE'
    ))
    AND (t.audience='BOTH' OR t.assignee_user_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION public.a6_my_tasks() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.a6_my_tasks() TO authenticated;

-- Invoker RPC intended only for the service credential used by the verified Edge function.
-- Locks are task -> classification -> staff/capability/grant -> pilot/participant/membership -> attestation.
CREATE FUNCTION public.a6_task_command(
  p_actor uuid, p_aal text, p_task uuid, p_action text,
  p_expected timestamptz DEFAULT NULL, p_status text DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE
  t public.tasks%ROWTYPE;
  r a6_task_private.task_rules%ROWTYPE;
  g public.role_grants%ROWTYPE;
  next_at timestamptz;
  note text := btrim(coalesce(p_note,''));
BEGIN
  IF p_actor IS NULL OR p_aal IS DISTINCT FROM 'aal2' OR p_action IS NULL OR p_action NOT IN ('CONTEXT','STATUS') THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  SELECT * INTO t FROM public.tasks WHERE id=p_task FOR UPDATE;
  IF NOT FOUND OR t.audience NOT IN ('STAFF','BOTH') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  SELECT * INTO r FROM a6_task_private.task_rules WHERE workflow_key=t.workflow_key FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF a6_task_private.task_needs_pilot(t,r.capability)
      AND (r.attestation_version IS NULL OR NOT a6_task_private.pilot_matches(t)) THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;

  SELECT rg.* INTO g
  FROM public.role_grants rg
  JOIN public.role_permissions rp ON rp.role_code=rg.role_code AND rp.capability=r.capability
  JOIN public.staff_profiles s ON s.user_id=rg.user_id AND s.organization_id=rg.organization_id AND s.active
  WHERE rg.user_id=p_actor AND rg.organization_id=t.organization_id AND rg.revoked_at IS NULL
    AND rg.valid_from<=clock_timestamp() AND (rg.valid_until IS NULL OR clock_timestamp()<rg.valid_until)
    AND (rg.participant_id IS NULL OR rg.participant_id=t.participant_id)
    AND (rg.pilot_id IS NULL OR rg.pilot_id=t.pilot_id)
    AND (rg.pilot_id IS NULL OR t.participant_id IS NULL OR a6_task_private.pilot_matches(t))
    AND (t.assignee_user_id=p_actor OR (p_action='CONTEXT' AND r.queue_context) OR (p_action='STATUS' AND r.delegate_status))
    AND (r.attestation_version IS NULL OR EXISTS (
      SELECT 1 FROM a6_task_private.attestations a
      WHERE a.grant_id=rg.id AND a.source_version=r.attestation_version AND a.revoked_at IS NULL
    ))
  ORDER BY rg.id LIMIT 1 FOR SHARE OF rg,rp,s;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF a6_task_private.task_needs_pilot(t,r.capability) OR (g.pilot_id IS NOT NULL AND t.participant_id IS NOT NULL) THEN
    PERFORM 1 FROM public.pilot_participants m
    JOIN public.pilots pi ON pi.id=m.pilot_id AND pi.organization_id=t.organization_id
    JOIN public.participants part ON part.id=m.participant_id AND part.organization_id=t.organization_id
    WHERE m.pilot_id=t.pilot_id AND m.participant_id=t.participant_id
      AND m.status='ACTIVE' AND pi.status='ACTIVE' AND part.active FOR SHARE OF pi,part,m;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  END IF;
  IF r.attestation_version IS NOT NULL THEN
    PERFORM 1 FROM a6_task_private.attestations a WHERE a.grant_id=g.id AND a.source_version=r.attestation_version
      AND a.revoked_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  END IF;
  IF g.valid_until IS NOT NULL AND clock_timestamp()>=g.valid_until THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  IF p_action='CONTEXT' THEN
    RETURN jsonb_build_object('ok',true,'task',jsonb_build_object(
      'id',t.id,'title',t.title,'status',t.status,'severity',t.severity,'updated_at',t.updated_at));
  END IF;
  IF p_expected IS NULL OR t.updated_at IS DISTINCT FROM p_expected THEN
    RETURN jsonb_build_object('error','STALE_TASK');
  END IF;
  IF p_status IS NULL OR NOT (CASE t.status::text
    WHEN 'OPEN' THEN p_status IN ('IN_PROGRESS','WAITING','DONE')
    WHEN 'IN_PROGRESS' THEN p_status IN ('WAITING','DONE')
    WHEN 'WAITING' THEN p_status IN ('IN_PROGRESS','DONE') ELSE false END) THEN
    RETURN jsonb_build_object('error','INVALID_TRANSITION');
  END IF;
  IF length(note)>800 THEN RETURN jsonb_build_object('error','INVALID_NOTE'); END IF;
  IF t.severity::text='RED' AND p_status IN ('WAITING','DONE') AND length(note)<3 THEN
    RETURN jsonb_build_object('error','DECISION_NOTE_REQUIRED');
  END IF;
  next_at := greatest(clock_timestamp(),t.updated_at+interval '1 microsecond');
  UPDATE public.tasks SET status=p_status::public.aidme_task_status,updated_at=next_at WHERE id=t.id;
  INSERT INTO public.workflow_events (organization_id,participant_id,pilot_id,actor_user_id,event_type,source_type,source_id,metadata)
  VALUES (t.organization_id,t.participant_id,t.pilot_id,p_actor,'TASK_STATUS_CHANGE','task',t.id::text,
    jsonb_build_object('from_status',t.status,'to_status',p_status,'decision_note',nullif(note,'')));
  RETURN jsonb_build_object('ok',true,'task',jsonb_build_object('id',t.id,'status',p_status,'updated_at',next_at));
END
$$;
REVOKE ALL ON FUNCTION public.a6_task_command(uuid,text,uuid,text,timestamptz,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.a6_task_command(uuid,text,uuid,text,timestamptz,text,text) TO service_role;
