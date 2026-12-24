import {
  buildReport,
  getObservationField,
  getPassProgress,
  getPassRows,
  SESSION_PHASE,
} from "./sessions.domain.js";

export function toSessionSummary({ _id, shelf, phase, createdAt }) {
  return { id: _id, shelf, phase, createdAt: createdAt.toISOString() };
}

export function toSessionView(session) {
  const common = { ...toSessionSummary(session), revision: session.revision };

  if (session.phase === SESSION_PHASE.COMPLETE) {
    return {
      ...common,
      completedAt: session.completedAt.toISOString(),
      ...buildReport(session),
    };
  }

  const field = getObservationField(session.phase);
  return {
    ...common,
    progress: getPassProgress(session),
    rows: getPassRows(session).map((row) => ({
      sku: row.sku,
      quantity: row[field] ?? null,
    })),
  };
}
