-- A6 disposable fixture only. Columns mirror the read-only schema inventory.
CREATE TYPE public.aidme_task_status AS ENUM ('OPEN','IN_PROGRESS','WAITING','DONE','CANCELLED');
CREATE TYPE public.aidme_rag AS ENUM ('GREEN','YELLOW','RED');
CREATE TABLE public.participants (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, user_id uuid, active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.staff_profiles (
  user_id uuid PRIMARY KEY, organization_id uuid, active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.role_grants (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, user_id uuid NOT NULL, role_code text NOT NULL,
  participant_id uuid, pilot_id uuid, valid_from timestamptz NOT NULL, valid_until timestamptz, revoked_at timestamptz
);
CREATE TABLE public.role_permissions (
  role_code text NOT NULL, capability text NOT NULL, PRIMARY KEY(role_code,capability)
);
CREATE TABLE public.pilots (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, status text NOT NULL
);
CREATE TABLE public.pilot_participants (
  pilot_id uuid NOT NULL, participant_id uuid NOT NULL, status text NOT NULL,
  PRIMARY KEY(pilot_id,participant_id)
);
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, participant_id uuid, pilot_id uuid,
  title text NOT NULL, description text, assignee_user_id uuid,
  due_at timestamptz,
  status public.aidme_task_status NOT NULL DEFAULT 'OPEN', severity public.aidme_rag NOT NULL DEFAULT 'GREEN',
  audience text NOT NULL, task_type text NOT NULL, workflow_key text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.workflow_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL, participant_id uuid, pilot_id uuid, actor_user_id uuid,
  event_type text NOT NULL, source_type text, source_id text,
  metadata jsonb NOT NULL DEFAULT '{}', occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.participants,public.staff_profiles,public.role_grants,public.role_permissions,
  public.pilots,public.pilot_participants,public.tasks,public.workflow_events FROM anon, authenticated;
GRANT ALL ON public.participants,public.staff_profiles,public.role_grants,public.role_permissions,
  public.pilots,public.pilot_participants,public.tasks,public.workflow_events TO service_role;
GRANT USAGE,SELECT ON SEQUENCE public.workflow_events_id_seq TO service_role;
