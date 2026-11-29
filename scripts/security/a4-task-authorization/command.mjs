import { authorize } from './contract.mjs';

// A transaction/authorization boundary for review only, with an in-memory test double.
// A real adapter must read trusted session, grants, staff, scope and task at this boundary.
const transitions = {
  OPEN: ['IN_PROGRESS', 'WAITING', 'DONE'],
  IN_PROGRESS: ['WAITING', 'DONE'],
  WAITING: ['IN_PROGRESS', 'DONE'],
  DONE: [],
};
const refuse = (status, error) => ({ status, error });

export async function reviewCommand(request, boundary) {
  if (!['CONTEXT', 'STATUS'].includes(request.action)) return refuse(400, 'INVALID_ACTION');
  try {
    return await boundary.inTransaction(async tx => {
      const snapshot = await tx.readCurrentAuthorization();
      const actor = snapshot.actor;
      if (!actor?.id) return refuse(401, 'SIGN_IN_REQUIRED');
      const lane = authorize({ ...snapshot, action: request.action });
      if (!lane) return refuse(403, 'FORBIDDEN');
      const task = snapshot.task;

      if (request.action === 'CONTEXT') {
        return { status: 200, task: await tx.readApprovedContext(lane) };
      }

      if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision !== task.revision) {
        return refuse(409, 'STALE_TASK');
      }
      const next = request.nextStatus;
      if (!Object.hasOwn(transitions, task.status) || !transitions[task.status].includes(next)) {
        return refuse(409, 'INVALID_TRANSITION');
      }

      const note = typeof request.note === 'string' ? request.note.trim().replace(/\s+/g, ' ') : '';
      if (task.critical === true && ['WAITING', 'DONE'].includes(next) && note.length < 3) {
        return refuse(422, 'DECISION_NOTE_REQUIRED');
      }
      if (note.length > 800) return refuse(400, 'INVALID_NOTE');

      const changed = await tx.updateStatusIfCurrent({ revision: task.revision, next });
      if (!changed) return refuse(409, 'STALE_TASK');
      await tx.appendStatusAudit({ from: task.status, to: next, note, actorId: actor.id });
      return { status: 200, task: { status: next, revision: changed.revision } };
    });
  } catch {
    // A read, audit or commit error fails the transaction. Never return database detail.
    return refuse(503, 'UNAVAILABLE');
  }
}
