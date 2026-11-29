import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authorize } from './contract.mjs';
import { reviewCommand } from './command.mjs';

const now = 1_000;
const staff = { id: 'staff-model', aal: 'aal2' };
const own = { id: 'participant-model', aal: 'aal1' };
const scope = { organizationId: 'example-org', participantId: 'example-person', pilotId: 'example-pilot' };
const grant = {
  ...scope, actorId: staff.id, validFrom: now - 20, validUntil: now + 20, revokedAt: null,
  capabilities: ['manage_tasks'], attestationCurrent: true,
};
const task = {
  ...scope, audience: 'STAFF', family: 'GENERAL', assigneeId: staff.id,
  requiresAttestation: false, revision: 1, status: 'OPEN', critical: true,
};
const authority = { activeStaffInOrg: true, ownsParticipant: false, grants: [grant] };

const operations = ['SELECT', 'CONTEXT', 'STATUS'];
const decision = (action, patch = {}) => authorize({ action, actor: staff, task, authority, now, ...patch });
const withGrant = replacement => ({ ...authority, grants: [{ ...grant, ...replacement }] });

test('active scoped AAL2 assignee with the permitted capability can read, view context and change status', () => {
  for (const op of operations) assert.equal(decision(op), 'staff', op);
});

for (const [name, patch] of [
  ['AAL1', { actor: { ...staff, aal: 'aal1' } }],
  ['unknown AAL', { actor: { ...staff, aal: undefined } }],
  ['missing authority', { authority: undefined }],
  ['inactive staff profile', { authority: { ...authority, activeStaffInOrg: false } }],
  ['unknown staff profile', { authority: { ...authority, activeStaffInOrg: undefined } }],
  ['revoked grant', { authority: withGrant({ revokedAt: now - 1 }) }],
  ['expired at exact boundary', { authority: withGrant({ validUntil: now }) }],
  ['not yet active', { authority: withGrant({ validFrom: now + 1 }) }],
  ['missing start date', { authority: withGrant({ validFrom: null }) }],
  ['missing grant', { authority: { ...authority, grants: [] } }],
  ['grant from wrong principal', { authority: withGrant({ actorId: 'other-staff' }) }],
  ['wrong organization', { authority: withGrant({ organizationId: 'other-org' }) }],
  ['wrong participant', { authority: withGrant({ participantId: 'other-person' }) }],
  ['wrong pilot', { authority: withGrant({ pilotId: 'other-pilot' }) }],
  ['unknown task scope', { task: { ...task, pilotId: undefined } }],
  ['unknown audience', { task: { ...task, audience: 'UNKNOWN' } }],
  ['unknown family', { task: { ...task, family: null } }],
  ['admin label without capability', { authority: withGrant({ capabilities: ['system_admin'] }) }],
  ['SER capability on general task', { authority: withGrant({ capabilities: ['manage_ser_tasks'] }) }],
  ['unknown attestation requirement', { task: { ...task, requiresAttestation: undefined } }],
]) {
  test('all staff operations deny ' + name, () => {
    for (const op of operations) assert.equal(decision(op, patch), null, op);
  });
}

test('null grants can be broad at org level, but independent grants never compose into one authorized scope', () => {
  const orgGrant = withGrant({ participantId: null, pilotId: null, validUntil: null });
  for (const op of operations) assert.equal(decision(op, { authority: orgGrant }), 'staff', op);
  const acrossGrants = { ...authority, grants: [
    { ...grant, participantId: 'other-person' },
    { ...grant, capabilities: [] },
    { ...grant, pilotId: 'other-pilot' },
  ] };
  for (const op of operations) assert.equal(decision(op, { authority: acrossGrants }), null, op);
});

test('SER capability distinguishes verified SER tasks from general and unclassified work', () => {
  const permissions = withGrant({ capabilities: ['manage_ser_tasks'] });
  for (const op of operations) assert.equal(decision(op, { task: { ...task, family: 'SER' }, authority: permissions }), 'staff', op);
});

test('legitimate non-assignee queue reads never grant context or write without an independent action approval', () => {
  const nonAssignee = { ...task, assigneeId: 'other-staff', workflowQueueApproved: { SELECT: true, CONTEXT: false, STATUS: true } };
  const queueGrant = withGrant({ queueActions: ['SELECT', 'CONTEXT'] });
  assert.equal(decision('SELECT', { task: nonAssignee, authority: queueGrant }), 'staff');
  assert.equal(decision('CONTEXT', { task: nonAssignee, authority: queueGrant }), null);
  assert.equal(decision('STATUS', { task: nonAssignee, authority: queueGrant }), null);
  assert.equal(decision('SELECT', { task: { ...nonAssignee, assigneeId: null }, authority: queueGrant }), 'staff');
});

test('BOTH stays staff-only in the candidate pending a separate participant contract', () => {
  const both = { ...task, audience: 'BOTH', participantPolicy: { approved: true, safeRow: true } };
  for (const op of operations) {
    assert.equal(decision(op, { task: both }), 'staff');
    assert.equal(decision(op, { task: both, actor: own, authority: { ownsParticipant: true } }), null);
  }
});

function participantTask(policy, overrides = {}) {
  return { ...task, audience: 'PARTICIPANT', assigneeId: own.id, participantPolicy: policy, ...overrides };
}

test('confirmed own non-sensitive PARTICIPANT rows are readable at AAL1 and AAL2 without a staff grant', () => {
  const selfTask = participantTask({ approved: true, safeRow: true });
  for (const aal of ['aal1', 'aal2']) {
    assert.equal(decision('SELECT', { task: selfTask, actor: { ...own, aal }, authority: { ownsParticipant: true } }), 'participant');
  }
  assert.equal(decision('SELECT', { task: selfTask, actor: own, authority: { ownsParticipant: false } }), null);
  assert.equal(decision('SELECT', { task: participantTask({ approved: true, safeRow: false }), actor: own, authority: { ownsParticipant: true } }), null);
  assert.equal(decision('SELECT', { task: participantTask({ safeRow: true }), actor: own, authority: { ownsParticipant: true } }), null);
});

test('participant mutation and context require an explicit per-action approval, ownership, and AAL2', () => {
  const policy = { approved: true, safeRow: true, CONTEXT: true };
  const self = { task: participantTask(policy), actor: { ...own, aal: 'aal2' }, authority: { ownsParticipant: true } };
  assert.equal(decision('CONTEXT', self), 'participant');
  assert.equal(decision('STATUS', self), null);
  assert.equal(decision('CONTEXT', { ...self, actor: own }), null);
  assert.equal(decision('CONTEXT', { ...self, task: participantTask(policy, { assigneeId: 'other' }) }), null);
});

test('#260 candidate gate requires current attestation on the grant that authorizes a sensitive action', () => {
  const sensitive = { ...task, requiresAttestation: true };
  for (const attestationCurrent of [false, undefined]) {
    for (const op of operations) assert.equal(decision(op, { task: sensitive, authority: withGrant({ attestationCurrent }) }), null);
  }
  assert.equal(decision('STATUS', { task: sensitive }), 'staff');
  assert.equal(decision('STATUS', { task: sensitive, authority: { ...authority, grants: [
    { ...grant, attestationCurrent: false },
    { ...grant, participantId: 'other-person', attestationCurrent: true },
  ] } }), null);
});

const request = { action: 'STATUS', expectedRevision: 1, nextStatus: 'DONE', note: 'Reviewed and agreed' };
function fixture(config = {}) {
  const store = { current: { ...task }, audits: [], touches: [] };
  const boundary = {
    async inTransaction(run) {
      const tx = {
        async readCurrentAuthorization() {
          store.touches.push('authorization');
          if (config.readFailure) throw Error('database read failure');
          return { actor: staff, task: store.current, authority, now, ...config.snapshot };
        },
        async readApprovedContext(lane) {
          store.touches.push('context');
          return lane === 'staff' ? { title: 'Synthetic staff task', auditCount: 1 } : { title: 'Your synthetic task' };
        },
        async updateStatusIfCurrent({ revision, next }) {
          store.touches.push('update');
          if (revision !== store.current.revision || config.conflict) return null;
          draft = { ...store.current, status: next, revision: revision + 1 };
          return draft;
        },
        async appendStatusAudit(event) {
          store.touches.push('audit');
          if (config.auditFailure) throw Error('database audit failure');
          pendingAudits.push(event);
        },
      };
      const pendingAudits = [];
      let draft = store.current;
      const result = await run(tx);
      if (config.commitFailure) throw Error('database commit failure');
      store.current = draft;
      store.audits.push(...pendingAudits);
      return result;
    },
  };
  return { store, boundary };
}

test('the server boundary returns a uniform denial before loading context or preparing writes', async () => {
  for (const snapshot of [{ authority: withGrant({ revokedAt: now }) }, { task: null }]) {
    for (const action of ['CONTEXT', 'STATUS']) {
      const { store, boundary } = fixture({ snapshot });
      assert.deepEqual(await reviewCommand({ ...request, action }, boundary), { status: 403, error: 'FORBIDDEN' });
      assert.deepEqual(store.touches, ['authorization']);
      assert.deepEqual(store.audits, []);
    }
  }
});

test('server CONTEXT returns only adapter-approved staff or participant fields', async () => {
  const first = fixture();
  assert.deepEqual(await reviewCommand({ action: 'CONTEXT' }, first.boundary), {
    status: 200, task: { title: 'Synthetic staff task', auditCount: 1 },
  });
  const second = fixture({ snapshot: {
    actor: { ...own, aal: 'aal2' }, task: participantTask({ approved: true, CONTEXT: true }),
    authority: { ownsParticipant: true },
  } });
  assert.deepEqual(await reviewCommand({ action: 'CONTEXT' }, second.boundary), {
    status: 200, task: { title: 'Your synthetic task' },
  });
  assert.deepEqual(second.store.touches, ['authorization', 'context']);
});

test('insufficient note does not attempt a critical status transition or audit insert', async () => {
  const { store, boundary } = fixture();
  for (const nextStatus of ['WAITING', 'DONE']) {
    assert.deepEqual(await reviewCommand({ ...request, nextStatus, note: '  ' }, boundary), {
      status: 422, error: 'DECISION_NOTE_REQUIRED',
    });
  }
  assert.deepEqual(store.touches, ['authorization', 'authorization']);
});

test('valid status and decision note commit once, and a stale retry cannot append a second event', async () => {
  const { store, boundary } = fixture();
  assert.deepEqual(await reviewCommand(request, boundary), { status: 200, task: { status: 'DONE', revision: 2 } });
  assert.deepEqual(store.audits, [{ from: 'OPEN', to: 'DONE', note: request.note, actorId: staff.id }]);
  assert.deepEqual(await reviewCommand(request, boundary), { status: 409, error: 'STALE_TASK' });
  assert.equal(store.audits.length, 1);
});

test('an adapter conflict, audit failure or commit failure leaves no partial status or event', async () => {
  for (const [failure, status] of [['conflict', 409], ['auditFailure', 503], ['commitFailure', 503]]) {
    const { store, boundary } = fixture({ [failure]: true });
    assert.equal((await reviewCommand(request, boundary)).status, status);
    assert.equal(store.current.status, 'OPEN');
    assert.deepEqual(store.audits, []);
  }
});

test('a later command rechecks the current grant even when the verified session remains elevated', async () => {
  const snapshot = { authority };
  const { store, boundary } = fixture({ snapshot });
  assert.equal((await reviewCommand({ action: 'CONTEXT' }, boundary)).status, 200);
  snapshot.authority = withGrant({ validUntil: now });
  assert.deepEqual(await reviewCommand(request, boundary), { status: 403, error: 'FORBIDDEN' });
  assert.deepEqual(store.touches, ['authorization', 'context', 'authorization']);
  assert.equal(store.current.status, 'OPEN');
});

test('read and sign-in failures return minimal errors with no context or mutation', async () => {
  const unauthenticated = fixture({ snapshot: { actor: null } });
  assert.deepEqual(await reviewCommand(request, unauthenticated.boundary), { status: 401, error: 'SIGN_IN_REQUIRED' });
  const unavailable = fixture({ readFailure: true });
  assert.deepEqual(await reviewCommand(request, unavailable.boundary), { status: 503, error: 'UNAVAILABLE' });
  assert.deepEqual(unavailable.store.touches, ['authorization']);
});
