-- Isolated A7 candidate. Retains the existing VÍA review class and idempotent same-assignee semantics.
CREATE FUNCTION public.a7_transfer_via_review(
  p_actor uuid, p_aal text, p_task uuid, p_expected timestamptz, p_target uuid, p_reason text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE
  t public.tasks%ROWTYPE;
  caller_grant public.role_grants%ROWTYPE;
  target_grant public.role_grants%ROWTYPE;
  reason text := btrim(coalesce(p_reason,''));
  changed_at timestamptz;
BEGIN
  IF p_actor IS NULL OR p_aal IS DISTINCT FROM 'aal2' THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  IF p_target IS NULL OR p_expected IS NULL OR length(reason) NOT BETWEEN 12 AND 200 THEN
    RETURN jsonb_build_object('error','INVALID_TRANSFER');
  END IF;
  SELECT * INTO t FROM public.tasks WHERE id=p_task FOR UPDATE;
  IF NOT FOUND OR t.workflow_key IS DISTINCT FROM 'via_go_review' OR t.audience<>'STAFF'
    OR t.status::text<>'OPEN' OR t.participant_id IS NULL THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  SELECT g.* INTO caller_grant
  FROM public.role_grants g JOIN public.staff_profiles s
    ON s.user_id=g.user_id AND s.organization_id=g.organization_id AND s.active
  WHERE g.user_id=p_actor AND g.organization_id=t.organization_id
    AND (g.participant_id IS NULL OR g.participant_id=t.participant_id)
    AND (g.pilot_id IS NULL OR g.pilot_id=t.pilot_id)
    AND g.revoked_at IS NULL AND g.valid_from<=clock_timestamp()
    AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())
    AND ((g.role_code='system_admin' AND g.participant_id IS NULL AND g.pilot_id IS NULL) OR EXISTS (
      SELECT 1 FROM public.role_permissions rp WHERE rp.role_code=g.role_code AND rp.capability='manage_tasks'))
  ORDER BY g.id LIMIT 1 FOR SHARE OF s,g;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF NOT (caller_grant.role_code='system_admin' AND caller_grant.participant_id IS NULL AND caller_grant.pilot_id IS NULL) THEN
    PERFORM 1 FROM public.role_permissions WHERE role_code=caller_grant.role_code AND capability='manage_tasks' FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  END IF;
  SELECT g.* INTO target_grant
  FROM public.role_grants g JOIN public.staff_profiles s
    ON s.user_id=g.user_id AND s.organization_id=g.organization_id AND s.active
  JOIN public.role_permissions rp ON rp.role_code=g.role_code AND rp.capability='edit_via'
  WHERE g.user_id=p_target AND g.organization_id=t.organization_id
    AND (g.participant_id IS NULL OR g.participant_id=t.participant_id)
    AND (g.pilot_id IS NULL OR g.pilot_id=t.pilot_id)
    AND g.role_code IN ('via_owner','clinical_professional')
    AND g.revoked_at IS NULL AND g.valid_from<=clock_timestamp()
    AND (g.valid_until IS NULL OR g.valid_until>clock_timestamp())
  ORDER BY g.id LIMIT 1 FOR SHARE OF s,g,rp;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','TARGET_OUT_OF_SCOPE'); END IF;
  IF caller_grant.pilot_id IS NOT NULL OR target_grant.pilot_id IS NOT NULL THEN
    PERFORM 1 FROM public.pilot_participants m
    JOIN public.pilots pi ON pi.id=m.pilot_id AND pi.organization_id=t.organization_id
    JOIN public.participants part ON part.id=m.participant_id AND part.organization_id=t.organization_id
    WHERE m.pilot_id=t.pilot_id AND m.participant_id=t.participant_id
      AND m.status='ACTIVE' AND pi.status='ACTIVE' AND part.active FOR SHARE OF pi,part,m;
  ELSE
    PERFORM 1 FROM public.participants part WHERE part.id=t.participant_id
      AND part.organization_id=t.organization_id AND part.active FOR SHARE;
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF caller_grant.valid_until IS NOT NULL AND caller_grant.valid_until<=clock_timestamp() THEN
    RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  IF target_grant.valid_until IS NOT NULL AND target_grant.valid_until<=clock_timestamp() THEN
    RETURN jsonb_build_object('error','TARGET_OUT_OF_SCOPE');
  END IF;
  IF t.updated_at IS DISTINCT FROM p_expected THEN RETURN jsonb_build_object('error','STALE_TASK'); END IF;
  IF t.assignee_user_id=p_target THEN RETURN jsonb_build_object('ok',true,'unchanged',true); END IF;
  changed_at := greatest(clock_timestamp(),t.updated_at+interval '1 microsecond');
  UPDATE public.tasks SET assignee_user_id=p_target,updated_at=changed_at WHERE id=t.id;
  INSERT INTO public.workflow_events(organization_id,participant_id,pilot_id,actor_user_id,event_type,source_type,source_id,metadata)
  VALUES (t.organization_id,t.participant_id,t.pilot_id,p_actor,'VIA_REVIEW_REASSIGNED','task',t.id::text,
    jsonb_build_object('previous_assignee_user_id',t.assignee_user_id,'target_user_id',p_target,'reason',reason));
  RETURN jsonb_build_object('ok',true,'task',jsonb_build_object('id',t.id,'status',t.status,'assignee_user_id',p_target,'updated_at',changed_at));
END
$$;
REVOKE ALL ON FUNCTION public.a7_transfer_via_review(uuid,text,uuid,timestamptz,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.a7_transfer_via_review(uuid,text,uuid,timestamptz,uuid,text) TO service_role;
