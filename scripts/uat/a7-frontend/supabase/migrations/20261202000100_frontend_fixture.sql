-- Disposable browser test contract only. IDs and rows below are synthetic.
CREATE TABLE public.participants (id uuid PRIMARY KEY, user_id uuid UNIQUE NOT NULL, active boolean NOT NULL DEFAULT true);
CREATE TABLE public.role_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, valid_from timestamptz NOT NULL DEFAULT now(), valid_until timestamptz, revoked_at timestamptz);
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.participants, public.role_grants FROM anon, authenticated;
GRANT SELECT ON public.participants, public.role_grants TO authenticated;
GRANT ALL ON public.participants, public.role_grants TO service_role;
CREATE POLICY own_recovery_participant ON public.participants FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY own_recovery_grants ON public.role_grants FOR SELECT TO authenticated USING (user_id=auth.uid());
