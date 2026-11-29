-- Standalone synthetic fixture for a disposable PostgreSQL instance.
-- Transaction rollback removes the synthetic schema and unprivileged test role.
\set ON_ERROR_STOP on
begin;
create schema a4_fixture;
create role a4_fixture_reader nologin nosuperuser nobypassrls;
set local search_path = a4_fixture, pg_catalog;

create table sample_tasks (
  task_key text primary key,
  organization text not null,
  person text,
  pilot text,
  assignee text,
  audience text not null,
  family text not null check (family in ('GENERAL', 'SER')),
  requires_attestation boolean not null,
  queue_read boolean not null default false,
  approved_safe_self boolean not null default false
);
create table sample_staff (
  actor text,
  organization text,
  active boolean not null,
  primary key (actor, organization)
);
create table sample_grants (
  actor text not null,
  organization text not null,
  person text,
  pilot text,
  capability text not null,
  valid_from timestamptz,
  valid_until timestamptz,
  revoked_at timestamptz,
  attestation_current boolean not null default false,
  queue_read boolean not null default false
);
create table sample_owners (
  actor text,
  organization text,
  person text,
  primary key (actor, organization, person)
);

insert into sample_tasks values
  ('mine', 'org-a', 'person-a', 'pilot-a', 'worker', 'STAFF', 'GENERAL', false, false, false),
  ('ser', 'org-a', 'person-a', 'pilot-a', 'ser-worker', 'STAFF', 'SER', false, false, false),
  ('attestation', 'org-a', 'person-a', 'pilot-a', 'worker', 'STAFF', 'GENERAL', true, false, false),
  ('queue', 'org-a', 'person-a', 'pilot-a', null, 'STAFF', 'GENERAL', false, true, false),
  ('self-safe', 'org-a', 'person-a', 'pilot-a', 'traveler', 'PARTICIPANT', 'GENERAL', false, false, true),
  ('self-private', 'org-a', 'person-a', 'pilot-a', 'traveler', 'PARTICIPANT', 'GENERAL', false, false, false),
  ('both', 'org-a', 'person-a', 'pilot-a', 'traveler', 'BOTH', 'GENERAL', false, false, true),
  ('other-org', 'org-b', 'person-a', 'pilot-a', 'worker', 'STAFF', 'GENERAL', false, false, false),
  ('other-person', 'org-a', 'person-b', 'pilot-a', 'worker', 'STAFF', 'GENERAL', false, false, false),
  ('other-pilot', 'org-a', 'person-a', 'pilot-b', 'worker', 'STAFF', 'GENERAL', false, false, false),
  ('expired', 'org-a', 'person-a', 'pilot-a', 'expired-worker', 'STAFF', 'GENERAL', false, false, false),
  ('revoked', 'org-a', 'person-a', 'pilot-a', 'revoked-worker', 'STAFF', 'GENERAL', false, false, false),
  ('offboarded', 'org-a', 'person-a', 'pilot-a', 'offboarded-worker', 'STAFF', 'GENERAL', false, false, false);

insert into sample_staff values
  ('worker', 'org-a', true), ('ser-worker', 'org-a', true), ('queue-worker', 'org-a', true),
  ('expired-worker', 'org-a', true), ('revoked-worker', 'org-a', true), ('offboarded-worker', 'org-a', false);
insert into sample_owners values ('traveler', 'org-a', 'person-a');
insert into sample_grants values
  ('worker', 'org-a', 'person-a', 'pilot-a', 'manage_tasks', transaction_timestamp(), null, null, false, false),
  ('ser-worker', 'org-a', 'person-a', 'pilot-a', 'manage_ser_tasks', transaction_timestamp(), null, null, false, false),
  ('queue-worker', 'org-a', null, null, 'manage_tasks', transaction_timestamp(), null, null, false, true),
  ('expired-worker', 'org-a', 'person-a', 'pilot-a', 'manage_tasks', transaction_timestamp(), statement_timestamp(), null, true, false),
  ('revoked-worker', 'org-a', 'person-a', 'pilot-a', 'manage_tasks', transaction_timestamp(), null, statement_timestamp(), true, false),
  ('offboarded-worker', 'org-a', 'person-a', 'pilot-a', 'manage_tasks', transaction_timestamp(), null, null, true, false);

-- Only the fixture role can test RLS. Related fixture tables contain synthetic authorization facts.
grant usage on schema a4_fixture to a4_fixture_reader;
grant select on all tables in schema a4_fixture to a4_fixture_reader;
alter table sample_tasks enable row level security;
alter table sample_tasks force row level security;
create policy proposed_read on sample_tasks for select to a4_fixture_reader using (
  (
    audience = 'PARTICIPANT' and approved_safe_self
    and current_setting('a4_fixture.aal', true) in ('aal1', 'aal2')
    and exists (
      select 1 from sample_owners o
      where o.actor = current_setting('a4_fixture.actor', true) and o.organization = sample_tasks.organization
        and o.person = sample_tasks.person
    )
  ) or (
    audience in ('STAFF', 'BOTH') and current_setting('a4_fixture.aal', true) = 'aal2'
    and exists (
      select 1
      from sample_grants g
      join sample_staff s on s.actor = g.actor and s.organization = g.organization and s.active
      where g.actor = current_setting('a4_fixture.actor', true)
        and g.organization = sample_tasks.organization
        and g.revoked_at is null
        and g.valid_from <= statement_timestamp()
        and (g.valid_until is null or statement_timestamp() < g.valid_until)
        and (g.person is null or g.person = sample_tasks.person)
        and (g.pilot is null or g.pilot = sample_tasks.pilot)
        and (g.capability = 'manage_tasks' or (family = 'SER' and g.capability = 'manage_ser_tasks'))
        and (not requires_attestation or g.attestation_current)
        and (assignee = g.actor or (sample_tasks.queue_read and g.queue_read))
    )
  )
);

create function expect_visible(label text, expected text[]) returns void
language plpgsql security invoker
as $body$
declare
  observed text[];
begin
  if current_user <> 'a4_fixture_reader' then
    raise exception 'Fixture did not switch to its non-bypass role';
  end if;
  select coalesce(array_agg(task_key order by task_key), array[]::text[]) into observed from sample_tasks;
  if observed is distinct from expected then
    raise exception 'Fixture %: observed %, expected %', label, observed, expected;
  end if;
  raise notice 'PASS: %', label;
end;
$body$;

select current_setting('server_version') as postgresql_version;
set local role a4_fixture_reader;
set local a4_fixture.actor = 'worker';
set local a4_fixture.aal = 'aal2';
select expect_visible('staff AAL2, excludes foreign org/person/pilot and unattested task', array['mine']);
set local a4_fixture.aal = 'aal1';
select expect_visible('staff AAL1', array[]::text[]);
set local a4_fixture.aal = 'aal2';
set local a4_fixture.actor = 'ser-worker';
select expect_visible('SER capability authorized only for SER fixture', array['ser']);
set local a4_fixture.actor = 'queue-worker';
select expect_visible('authorized non-assignee sees the approved queue', array['queue']);
set local a4_fixture.actor = 'expired-worker';
select expect_visible('expired grant', array[]::text[]);
set local a4_fixture.actor = 'revoked-worker';
select expect_visible('revoked grant', array[]::text[]);
set local a4_fixture.actor = 'offboarded-worker';
select expect_visible('inactive staff profile', array[]::text[]);
set local a4_fixture.actor = 'traveler';
set local a4_fixture.aal = 'aal1';
select expect_visible('own safe participant row only at AAL1', array['self-safe']);
set local a4_fixture.aal = 'aal2';
select expect_visible('own safe participant row only at AAL2 including hold on BOTH', array['self-safe']);
set local a4_fixture.actor = 'unrelated-actor';
select expect_visible('other participant has no access', array[]::text[]);
set local a4_fixture.actor = 'worker';

reset role;
update sample_grants set attestation_current = true where actor = 'worker';
set local role a4_fixture_reader;
select expect_visible('current attestation authorizes its matching task', array['attestation', 'mine']);
reset role;
update sample_grants set revoked_at = statement_timestamp() where actor = 'worker';
set local role a4_fixture_reader;
select expect_visible('same elevated fixture session after revocation', array[]::text[]);
reset role;
rollback;
