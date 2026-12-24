export const SESSION_PHASE = Object.freeze({
  FIRST_COUNT: "first_count",
  RECOUNT: "recount",
  COMPLETE: "complete",
});

export function isActivePhase(phase) {
  return phase === SESSION_PHASE.FIRST_COUNT || phase === SESSION_PHASE.RECOUNT;
}

export function getObservationField(phase) {
  if (!isActivePhase(phase)) {
    throw new RangeError("An active count phase is required");
  }

  return phase === SESSION_PHASE.FIRST_COUNT ? "firstCount" : "recount";
}

function needsRecount(row) {
  return row.firstCount !== row.expected;
}

function isRecorded(quantity) {
  return quantity !== null && quantity !== undefined;
}

export function getPassRows(session) {
  const field = getObservationField(session.phase);
  return field === "recount"
    ? session.rows.filter(needsRecount)
    : [...session.rows];
}

function getMissingSkus(rows, field) {
  return rows.filter((row) => !isRecorded(row[field])).map((row) => row.sku);
}

export function getPassProgress(session) {
  const rows = getPassRows(session);
  const missingSkus = getMissingSkus(rows, getObservationField(session.phase));

  return { counted: rows.length - missingSkus.length, total: rows.length };
}

export function planObservation(session, sku, quantity) {
  if (session.phase === SESSION_PHASE.COMPLETE) {
    return { code: "SESSION_COMPLETE" };
  }

  const field = getObservationField(session.phase);
  const index = session.rows.findIndex((row) => row.sku === sku);
  if (index === -1) {
    return { code: "SKU_NOT_FOUND" };
  }

  if (
    session.phase === SESSION_PHASE.RECOUNT &&
    !needsRecount(session.rows[index])
  ) {
    return { code: "SKU_NOT_IN_RECOUNT" };
  }

  return { index, field, quantity };
}

export function planFinish(session) {
  if (session.phase === SESSION_PHASE.COMPLETE) {
    return { code: "SESSION_COMPLETE" };
  }

  const rows = getPassRows(session);
  const missingSkus = getMissingSkus(rows, getObservationField(session.phase));
  if (missingSkus.length > 0) {
    return { code: "PASS_INCOMPLETE", missingSkus };
  }

  if (session.phase === SESSION_PHASE.FIRST_COUNT && rows.some(needsRecount)) {
    return { phase: SESSION_PHASE.RECOUNT };
  }

  return { phase: SESSION_PHASE.COMPLETE };
}

export function buildReport(session) {
  if (session.phase !== SESSION_PHASE.COMPLETE) {
    throw new RangeError("A report requires a completed session");
  }

  const matched = [];
  const confirmed = [];
  const disputed = [];
  let shortageUnits = 0;
  let surplusUnits = 0;

  for (const { sku, expected, firstCount, recount } of session.rows) {
    if (!isRecorded(firstCount)) {
      throw new Error("A completed session is missing a first count");
    }

    const row = { sku, expected, firstCount, recount };
    if (firstCount === expected) {
      matched.push({ ...row, outcome: "matched", delta: null });
      continue;
    }

    if (!isRecorded(recount)) {
      throw new Error("A completed session is missing a required recount");
    }

    if (recount !== firstCount) {
      disputed.push({ ...row, outcome: "verify_manually", delta: null });
      continue;
    }

    const delta = recount - expected;
    shortageUnits += Math.max(0, -delta);
    surplusUnits += Math.max(0, delta);
    confirmed.push({ ...row, outcome: "confirmed_difference", delta });
  }

  return {
    summary: {
      matched: matched.length,
      confirmedDifferences: confirmed.length,
      verifyManually: disputed.length,
      shortageUnits,
      surplusUnits,
    },
    rows: [...disputed, ...confirmed, ...matched],
  };
}
