import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReport,
  getPassProgress,
  getPassRows,
  planFinish,
  planObservation,
} from "../src/modules/sessions/sessions.domain.js";

const sampleRows = [
  { sku: "PEN-BLUE", expected: 12, firstCount: 10, recount: 10 },
  { sku: "PEN-BLACK", expected: 8, firstCount: 10, recount: 10 },
  { sku: "PAD-A5", expected: 6, firstCount: 6, recount: null },
  { sku: "TAPE", expected: 5, firstCount: 3, recount: 4 },
  { sku: "CLIP-BOX", expected: 0, firstCount: 0, recount: null },
];

test("counts a saved zero and lists missing first counts in sheet order", () => {
  const rows = sampleRows.map((row) => ({
    ...row,
    firstCount: null,
    recount: null,
  }));
  rows[4].firstCount = 0;
  const session = { phase: "first_count", rows };

  assert.deepEqual(
    getPassRows(session).map(({ sku }) => sku),
    ["PEN-BLUE", "PEN-BLACK", "PAD-A5", "TAPE", "CLIP-BOX"],
  );
  assert.deepEqual(getPassProgress(session), { counted: 1, total: 5 });
  assert.deepEqual(planFinish(session), {
    code: "PASS_INCOMPLETE",
    missingSkus: ["PEN-BLUE", "PEN-BLACK", "PAD-A5", "TAPE"],
  });
});

test("an omitted first count still blocks finishing a zero-baseline row", () => {
  const rows = [{ sku: "CLIP-BOX", expected: 0, recount: null }];
  const session = { phase: "first_count", rows };

  assert.deepEqual(getPassProgress(session), { counted: 0, total: 1 });
  assert.deepEqual(planFinish(session), {
    code: "PASS_INCOMPLETE",
    missingSkus: ["CLIP-BOX"],
  });
});

test("advances a fully counted sheet with a mismatch to recount", () => {
  const rows = sampleRows.map((row) => ({ ...row, recount: null }));
  const session = { phase: "first_count", rows };

  assert.deepEqual(getPassProgress(session), { counted: 5, total: 5 });
  assert.deepEqual(planFinish(session), { phase: "recount" });
});

test("an all-match sheet finishes after the first pass and has no recounts or deltas", () => {
  const rows = sampleRows.map((row) => ({
    ...row,
    firstCount: row.expected,
    recount: null,
  }));
  const session = { phase: "first_count", rows };
  const transition = planFinish(session);

  assert.deepEqual(transition, { phase: "complete" });
  assert.deepEqual(buildReport({ ...session, ...transition }), {
    summary: {
      matched: 5,
      confirmedDifferences: 0,
      verifyManually: 0,
      shortageUnits: 0,
      surplusUnits: 0,
    },
    rows: rows.map((row) => ({ ...row, outcome: "matched", delta: null })),
  });
});

test("selects only mismatches and treats zero as a completed recount observation", () => {
  const rows = sampleRows.map((row) => ({
    ...row,
    recount: row.sku === "PEN-BLUE" ? 0 : null,
  }));
  const session = { phase: "recount", rows };

  assert.deepEqual(
    getPassRows(session).map(({ sku }) => sku),
    ["PEN-BLUE", "PEN-BLACK", "TAPE"],
  );
  assert.deepEqual(getPassProgress(session), { counted: 1, total: 3 });
  assert.deepEqual(planFinish(session), {
    code: "PASS_INCOMPLETE",
    missingSkus: ["PEN-BLACK", "TAPE"],
  });
});

test("plans a quantity correction without changing the stored first count or array position", () => {
  const rows = sampleRows.map((row) => ({ ...row, recount: null }));
  const session = { phase: "first_count", rows };

  assert.deepEqual(planObservation(session, "PAD-A5", 0), {
    index: 2,
    field: "firstCount",
    quantity: 0,
  });
  assert.deepEqual(
    planObservation({ ...session, phase: "recount" }, "TAPE", 5),
    {
      index: 3,
      field: "recount",
      quantity: 5,
    },
  );
  assert.deepEqual(rows[2], {
    sku: "PAD-A5",
    expected: 6,
    firstCount: 6,
    recount: null,
  });
  assert.deepEqual(rows[3], {
    sku: "TAPE",
    expected: 5,
    firstCount: 3,
    recount: null,
  });
});

test("rejects unknown SKUs, matched recount rows and changes to completed sessions", () => {
  const recount = { phase: "recount", rows: sampleRows };
  const complete = { phase: "complete", rows: sampleRows };

  assert.deepEqual(planObservation(recount, "MISSING", 0), {
    code: "SKU_NOT_FOUND",
  });
  assert.deepEqual(planObservation(recount, "CLIP-BOX", 0), {
    code: "SKU_NOT_IN_RECOUNT",
  });
  assert.deepEqual(planObservation(complete, "PEN-BLUE", 0), {
    code: "SESSION_COMPLETE",
  });
  assert.deepEqual(planFinish(complete), { code: "SESSION_COMPLETE" });
});

test("finishes a fully recorded recount even when the observations disagree", () => {
  const session = { phase: "recount", rows: sampleRows };

  assert.deepEqual(getPassProgress(session), { counted: 3, total: 3 });
  assert.deepEqual(planFinish(session), { phase: "complete" });
});

test("two zero observations confirm the entire expected quantity as a shortage", () => {
  const row = { sku: "TAPE", expected: 5, firstCount: 0, recount: 0 };
  const session = { phase: "recount", rows: [row] };
  const transition = planFinish(session);

  assert.deepEqual(getPassProgress(session), { counted: 1, total: 1 });
  assert.deepEqual(transition, { phase: "complete" });
  assert.deepEqual(buildReport({ ...session, ...transition }), {
    summary: {
      matched: 0,
      confirmedDifferences: 1,
      verifyManually: 0,
      shortageUnits: 5,
      surplusUnits: 0,
    },
    rows: [{ ...row, outcome: "confirmed_difference", delta: -5 }],
  });
});

test("classifies the sample, keeps original order within outcomes and totals both deltas separately", () => {
  const rows = Object.freeze(
    sampleRows.map((row) => Object.freeze({ ...row })),
  );
  const session = Object.freeze({ phase: "complete", rows });

  assert.deepEqual(buildReport(session), {
    summary: {
      matched: 2,
      confirmedDifferences: 2,
      verifyManually: 1,
      shortageUnits: 2,
      surplusUnits: 2,
    },
    rows: [
      {
        sku: "TAPE",
        expected: 5,
        firstCount: 3,
        recount: 4,
        outcome: "verify_manually",
        delta: null,
      },
      {
        sku: "PEN-BLUE",
        expected: 12,
        firstCount: 10,
        recount: 10,
        outcome: "confirmed_difference",
        delta: -2,
      },
      {
        sku: "PEN-BLACK",
        expected: 8,
        firstCount: 10,
        recount: 10,
        outcome: "confirmed_difference",
        delta: 2,
      },
      {
        sku: "PAD-A5",
        expected: 6,
        firstCount: 6,
        recount: null,
        outcome: "matched",
        delta: null,
      },
      {
        sku: "CLIP-BOX",
        expected: 0,
        firstCount: 0,
        recount: null,
        outcome: "matched",
        delta: null,
      },
    ],
  });
});

test("keeps a recount that returns to the expectation in manual verification", () => {
  const rows = [{ sku: "TAPE", expected: 5, firstCount: 3, recount: 5 }];

  assert.deepEqual(buildReport({ phase: "complete", rows }), {
    summary: {
      matched: 0,
      confirmedDifferences: 0,
      verifyManually: 1,
      shortageUnits: 0,
      surplusUnits: 0,
    },
    rows: [
      {
        sku: "TAPE",
        expected: 5,
        firstCount: 3,
        recount: 5,
        outcome: "verify_manually",
        delta: null,
      },
    ],
  });
});

test("refuses to construct a report without a completed phase and all required observations", () => {
  const row = sampleRows[0];

  assert.throws(
    () => buildReport({ phase: "recount", rows: [row] }),
    /completed session/,
  );
  assert.throws(
    () =>
      buildReport({ phase: "complete", rows: [{ ...row, firstCount: null }] }),
    /missing a first count/,
  );
  assert.throws(
    () => buildReport({ phase: "complete", rows: [{ ...row, recount: null }] }),
    /missing a required recount/,
  );
});
