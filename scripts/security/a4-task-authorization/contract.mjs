// Review candidate used by synthetic fixtures only. Inputs represent server-resolved facts.
const audiences = new Set(['STAFF', 'PARTICIPANT', 'BOTH']);
const actions = new Set(['SELECT', 'CONTEXT', 'STATUS']);
const staffTaskFamilies = new Set(['GENERAL', 'SER']);
const validScopeId = id => id === null || (typeof id === 'string' && id.length > 0);

function matchesScope(grant, actor, task, now) {
  return grant?.actorId === actor.id && grant.organizationId === task.organizationId &&
    grant.revokedAt === null &&
    Number.isFinite(grant.validFrom) && grant.validFrom <= now &&
    (grant.validUntil === null || (Number.isFinite(grant.validUntil) && now < grant.validUntil)) &&
    (grant.participantId === null || grant.participantId === task.participantId) &&
    (grant.pilotId === null || grant.pilotId === task.pilotId);
}

export function authorize({ action, actor, task, authority, now }) {
  if (!actions.has(action) || !actor?.id || !task?.organizationId ||
      !audiences.has(task.audience) || !authority || !Number.isFinite(now) ||
      !validScopeId(task.participantId) || !validScopeId(task.pilotId) ||
      !['aal1', 'aal2'].includes(actor.aal)) return null;

  if (task.audience === 'PARTICIPANT') {
    const policy = task.participantPolicy;
    if (!task.participantId || authority.ownsParticipant !== true || policy?.approved !== true) return null;
    if (action === 'SELECT' && policy.safeRow === true) return 'participant';
    if (actor.aal === 'aal2' && policy[action] === true &&
        task.assigneeId === actor.id && action !== 'SELECT') return 'participant';
    return null;
  }

  // An unclassified BOTH task stays on the staff path pending approval of a participant contract.
  if (actor.aal !== 'aal2' || authority.activeStaffInOrg !== true ||
      !staffTaskFamilies.has(task.family) || typeof task.requiresAttestation !== 'boolean' ||
      !Array.isArray(authority.grants)) return null;

  const assigned = task.assigneeId === actor.id;
  return authority.grants.some(grant => {
    if (!matchesScope(grant, actor, task, now) || !Array.isArray(grant.capabilities)) return false;
    const capable = grant.capabilities.includes('manage_tasks') ||
      (task.family === 'SER' && grant.capabilities.includes('manage_ser_tasks'));
    if (!capable || (task.requiresAttestation && grant.attestationCurrent !== true)) return false;
    return assigned || (task.workflowQueueApproved?.[action] === true &&
      Array.isArray(grant.queueActions) && grant.queueActions.includes(action));
  }) ? 'staff' : null;
}
