import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journeyRoute, participantJourney } from './journey.mjs';

const action = (overrides = {}) => ({
  id: 'roadmap', title: 'roadTask', own: true, visible: true, status: 'OPEN',
  requiredFromParticipant: true, destination: 'roadmap', destinationGate: 'allowed', ...overrides,
});
const show = (overrides = {}) => participantJourney({
  audience: 'participant-only', selfScope: true, stage: 'via', dataStatus: 'ready',
  actions: [], assurance: 'aal2', ...overrides,
});

test('unknown identity, staff, mixed roles and unconfirmed self scope receive no participant override', () => {
  for (const audience of ['unknown', 'staff', 'mixed']) assert.equal(show({ audience }), null);
  assert.equal(show({ selfScope: false }), null);
  assert.equal(participantJourney(), null);
});

test('only confirmed own visible real steps determine the single count and one action', () => {
  const roadmap = action();
  const info = action({ id: 'info', destination: 'guide', requiredFromParticipant: false });
  const eligible = action({ id: 'waiting', status: 'WAITING' });
  const model = show({ actions: [info, roadmap, roadmap, eligible, action({ id: 'other', own: false }),
    action({ id: 'hidden', visible: false }), action({ id: 'done', status: 'DONE' }), null] });
  assert.equal(model.openCount, 2);
  assert.deepEqual(model.required.map(row => row.id), ['roadmap', 'waiting']);
  assert.equal(model.next.id, 'roadmap');
  assert.equal(model.optional[0].target, 'guide');
});

test('confirmed SUBMITTED and zero required work allow acknowledgement with optional items', () => {
  const model = show({ roadmap: 'SUBMITTED', actions: [action({ requiredFromParticipant: false })] });
  assert.equal(model.state, 'submitted');
  assert.equal(model.next, null);
  assert.equal(model.openCount, 0);
  assert.equal(model.optional.length, 1);
  assert.equal(show({ roadmap: 'SUBMITTED', actions: [action()] }).state, 'action');
  assert.equal(show().state, 'quiet');
  assert.equal(show({ roadmap: 'DONE' }).state, 'quiet');
});

test('loading, stale or missing input hides the count, task targets and acknowledgement', () => {
  for (const dataStatus of ['loading', 'unknown', 'stale']) {
    const model = show({ dataStatus, roadmap: 'SUBMITTED', actions: [action()] });
    assert.equal(model.state, dataStatus === 'loading' ? 'loading' : 'unknown');
    assert.equal(model.openCount, null);
    assert.equal(model.next, null);
    assert.ok(!model.availableViews.includes('roadmap'));
  }
  assert.equal(show({ actions: undefined }).state, 'unknown');
  assert.equal(show({ stage: 'not-a-phase' }).openCount, null);
});

test('the VÍA menu stays stable and direct SER entry does not open there', () => {
  const model = show({ canOpenDay: true, canCheckIn: true, actions: [action({ destination: 'checkin' })] });
  assert.deepEqual(model.navigation, ['overview', 'journey', 'tasks', 'help']);
  assert.equal(model.next.target, 'tasks');
  for (const route of ['day', 'checkin']) assert.equal(journeyRoute(model, route).view, 'overview');
});

test('SER requires separate authorization and loaded data for check-in and the daily plan', () => {
  const endpoint = { stage: 'ser', actions: [action({ destination: 'checkin' })] };
  const onlyCheckin = show({ ...endpoint, canCheckIn: true });
  assert.equal(onlyCheckin.next.target, 'checkin');
  assert.ok(!onlyCheckin.availableViews.includes('day'));
  const onlyDay = show({ ...endpoint, canOpenDay: true });
  assert.equal(onlyDay.next.target, 'tasks');
  assert.ok(onlyDay.availableViews.includes('day'));
  assert.ok(!show({ ...endpoint, canOpenDay: true, dataStatus: 'loading' }).availableViews.includes('day'));
});

test('VIDA can open its own gated task without adding an analysis surface', () => {
  const model = show({ stage: 'vida', actions: [action({ destination: 'vida-plan' })] });
  assert.deepEqual(journeyRoute(model, 'vida-plan'), { view: 'vida-plan', section: 'tasks' });
  for (const key of ['analysis', 'see-progress', 'participants', 'staff']) {
    assert.equal(journeyRoute(model, key).view, 'overview');
  }
});

test('new VÍA requires an explicit authorization and retains only supplied history and current work', () => {
  const options = { stage: 'new-via', actions: [action()], history: ['vida', 'ser', 'via', 'other'] };
  const model = show({ ...options, newViaAuthorized: true });
  assert.equal(model.newVia, true);
  assert.deepEqual(model.phases, ['via', 'ser', 'vida']);
  assert.deepEqual(model.history, ['via', 'ser', 'vida']);
  assert.equal(model.next.id, 'roadmap');
  const hidden = show(options);
  assert.equal(hidden.newVia, false);
  assert.equal(hidden.next, null);
  assert.deepEqual(hidden.history, []);
});

test('closure only offers contact when there is a confirmed channel and keeps outstanding work visible', () => {
  assert.equal(show({ stage: 'closed' }).state, 'closed');
  assert.ok(!show({ stage: 'closed' }).availableViews.includes('contact'));
  assert.equal(show({ stage: 'closed', contactAvailable: true }).state, 'closed-contact');
  assert.equal(show({ stage: 'closed', actions: [action()] }).state, 'action');
});

test('AAL1 and AAL2 never override the upstream destination gate', () => {
  for (const assurance of ['aal1', 'aal2']) {
    const denied = show({ assurance, actions: [action({ destinationGate: 'denied' })] });
    assert.equal(denied.assurance, assurance);
    assert.equal(denied.next.target, 'tasks');
    assert.ok(!denied.availableViews.includes('roadmap'));
    const verify = show({ assurance, actions: [action({ destinationGate: 'needs-verification' })] });
    assert.equal(verify.next.target, 'security');
    assert.equal(verify.openCount, 1);
    assert.ok(!verify.availableViews.includes('roadmap'));
  }
});

test('account, security, docs, guide, rights and SOS have stable section context', () => {
  const model = show();
  for (const route of ['account', 'security', 'privacy', 'sos']) {
    assert.deepEqual(journeyRoute(model, route), { view: route, section: 'help' });
  }
  for (const route of ['documents', 'guide']) assert.equal(journeyRoute(model, route).section, 'journey');
});

test('unsafe hrefs and unknown paths are not promoted to routes', () => {
  for (const destination of ['https://example.com', '//example.com', '__proto__', 'constructor']) {
    const model = show({ actions: [action({ destination })] });
    assert.equal(model.next.target, 'tasks');
    assert.equal(journeyRoute(model, destination).view, 'overview');
  }
});
