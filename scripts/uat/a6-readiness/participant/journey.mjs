const NAVIGATION = ['overview', 'journey', 'tasks', 'help'];
const PHASES = ['via', 'ser', 'vida'];
const OPEN = new Set(['OPEN', 'IN_PROGRESS', 'WAITING']);
const DESTINATIONS = new Set(['roadmap', 'vida-plan', 'checkin', 'guide']);
const PARENTS = {
  contact: 'journey', guide: 'journey', documents: 'journey', day: 'journey',
  roadmap: 'tasks', 'vida-plan': 'tasks', checkin: 'tasks',
  sos: 'help', privacy: 'help', account: 'help', security: 'help',
};
const BASE_VIEWS = [...NAVIGATION, 'guide', 'documents', 'sos', 'privacy', 'account', 'security'];

function ownActions(actions) {
  const seen = new Set();
  return actions.filter(action => {
    if (action?.own !== true || action.visible !== true || typeof action.id !== 'string' ||
        !action.id || !OPEN.has(action.status) || seen.has(action.id)) return false;
    seen.add(action.id);
    return true;
  });
}

/**
 * Display only. The adapter must resolve active roles, personal scope, source freshness,
 * action order and destination gates upstream. Supply one record per real step and
 * only set ready once the complete personal inventory has been resolved.
 * This module grants no access.
 */
export function participantJourney(snapshot = {}) {
  if (snapshot.audience !== 'participant-only' || snapshot.selfScope !== true) return null;

  const newVia = snapshot.stage === 'new-via' && snapshot.newViaAuthorized === true;
  const stage = newVia ? 'new-via' : [...PHASES, 'closed'].find(phase => phase === snapshot.stage) ?? null;
  const ser = stage === 'ser';
  const ready = snapshot.dataStatus === 'ready' && stage !== null && Array.isArray(snapshot.actions);
  const known = ready ? ownActions(snapshot.actions) : [];
  const availableViews = [...BASE_VIEWS];
  if (snapshot.contactAvailable === true) availableViews.push('contact');
  if (ready && ser && snapshot.canOpenDay === true) availableViews.push('day');
  if (ready && ser && snapshot.canCheckIn === true) availableViews.push('checkin');

  const actions = known.map(action => {
    let target = 'tasks';
    if (action.destinationGate === 'needs-verification') target = 'security';
    if (action.destinationGate === 'allowed' && DESTINATIONS.has(action.destination) &&
        (action.destination !== 'checkin' || availableViews.includes('checkin'))) {
      target = action.destination;
      if (!availableViews.includes(target)) availableViews.push(target);
    }
    return {
      id: action.id, title: action.title, required: action.requiredFromParticipant === true,
      target,
    };
  });

  const required = actions.filter(action => action.required);
  const submitted = stage === 'via' && ready && snapshot.roadmap === 'SUBMITTED';
  let state = snapshot.dataStatus === 'loading' ? 'loading' : 'unknown';
  if (ready) {
    if (required.length) state = 'action';
    else if (submitted) state = 'submitted';
    else if (stage === 'closed') state = snapshot.contactAvailable === true ? 'closed-contact' : 'closed';
    else state = 'quiet';
  }

  return {
    navigation: [...NAVIGATION], phases: [...PHASES], stage, newVia,
    availableViews, contactAvailable: availableViews.includes('contact'),
    required, optional: actions.filter(action => !action.required),
    openCount: ready ? required.length : null, next: required[0] ?? null, state,
    history: ready && Array.isArray(snapshot.history) ? PHASES.filter(phase => snapshot.history.includes(phase)) : [],
    assurance: ['aal1', 'aal2'].includes(snapshot.assurance) ? snapshot.assurance : null,
  };
}

export function journeyRoute(model, requested) {
  const view = model?.availableViews.includes(requested) ? requested : 'overview';
  return { view, section: Object.hasOwn(PARENTS, view) ? PARENTS[view] : view };
}
