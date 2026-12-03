-- Disposable browser test contract only. IDs and rows below are synthetic.
CREATE TABLE public.participants (id uuid PRIMARY KEY, user_id uuid UNIQUE NOT NULL, active boolean NOT NULL DEFAULT true, organization_id uuid, code_name text);
CREATE TABLE public.role_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, valid_from timestamptz NOT NULL DEFAULT now(), valid_until timestamptz, revoked_at timestamptz, organization_id uuid, participant_id uuid, pilot_id uuid, role_code text);
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.participants, public.role_grants FROM anon, authenticated;
GRANT SELECT ON public.participants, public.role_grants TO authenticated;
GRANT ALL ON public.participants, public.role_grants TO service_role;
CREATE POLICY own_recovery_participant ON public.participants FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY own_recovery_grants ON public.role_grants FOR SELECT TO authenticated USING (user_id=auth.uid());

CREATE TABLE public.form_definitions(id uuid PRIMARY KEY,key text NOT NULL,title_no text NOT NULL);
CREATE TABLE public.form_versions(id uuid PRIMARY KEY,form_definition_id uuid NOT NULL,version integer NOT NULL,schema_json jsonb NOT NULL,published_at timestamptz,retired_at timestamptz);
CREATE TABLE public.form_submissions(id uuid PRIMARY KEY,participant_id uuid NOT NULL,form_version_id uuid NOT NULL,status text NOT NULL,submitted_at timestamptz,updated_at timestamptz,payload jsonb NOT NULL);
ALTER TABLE public.form_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.form_definitions,public.form_versions,public.form_submissions TO authenticated;
GRANT ALL ON public.form_definitions,public.form_versions,public.form_submissions TO service_role;
CREATE POLICY fixture_chart_definition ON public.form_definitions FOR SELECT TO authenticated USING (auth.jwt()->>'aal'='aal2');
CREATE POLICY fixture_chart_version ON public.form_versions FOR SELECT TO authenticated USING (auth.jwt()->>'aal'='aal2');
CREATE POLICY fixture_card_staff ON public.participants FOR SELECT TO authenticated USING (
  auth.jwt()->>'aal'='aal2' AND EXISTS (
    SELECT 1 FROM public.role_grants g WHERE g.user_id=auth.uid() AND g.organization_id=participants.organization_id
      AND g.participant_id=participants.id AND g.role_code IN ('via_owner','clinical_professional') AND g.revoked_at IS NULL
      AND g.valid_from<=now() AND (g.valid_until IS NULL OR g.valid_until>now())
  )
);
CREATE POLICY fixture_submitted_via ON public.form_submissions FOR SELECT TO authenticated USING (
  auth.jwt()->>'aal'='aal2' AND status='SUBMITTED' AND EXISTS (
    SELECT 1 FROM public.participants p JOIN public.role_grants g ON g.organization_id=p.organization_id AND g.participant_id=p.id
    WHERE p.id=form_submissions.participant_id AND g.user_id=auth.uid()
      AND g.role_code IN ('via_owner','clinical_professional') AND g.revoked_at IS NULL AND g.valid_from<=now()
      AND (g.valid_until IS NULL OR g.valid_until>now())
  )
);
