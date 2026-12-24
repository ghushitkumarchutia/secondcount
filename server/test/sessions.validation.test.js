import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseCreateSession,
  parseFinishPass,
  parseSaveQuantity,
  parseSessionId,
  parseSku,
} from "../src/modules/sessions/sessions.validation.js";

const id = "9b5f14b0-9324-4bd0-8a4c-00724cae2225";
const validPass = { phase: "first_count", revision: 0 };
const validSheet = {
  id,
  shelf: "Shelf A",
  rows: [{ sku: "0012", expected: 0 }],
};

function assertInvalid(result, field, code) {
  assert.equal(result.value, null);
  assert.ok(
    result.issues.some((issue) => issue.field === field && issue.code === code),
  );
}

test("accepts a one-row sheet and preserves leading zeroes in the SKU", () => {
  assert.deepEqual(parseCreateSession(validSheet), {
    value: validSheet,
    issues: [],
  });
});

test("normalizes a fifty-row sheet, preserves its order and accepts both quantity limits", () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({
    sku: `  bin-${index}._a  `,
    expected: index === 0 ? 0 : 99999,
  }));
  const input = { id, shelf: "  Shelf B  ", rows };

  assert.deepEqual(parseCreateSession(input), {
    value: {
      id,
      shelf: "Shelf B",
      rows: rows.map(({ sku, expected }) => ({
        sku: sku.trim().toUpperCase(),
        expected,
      })),
    },
    issues: [],
  });
  assert.equal(input.shelf, "  Shelf B  ");
  assert.equal(input.rows[0].sku, "  bin-0._a  ");
});

test("rejects sheets with zero or more than fifty rows and non-array rows", () => {
  for (const rows of [[], Array(51).fill(validSheet.rows[0]), null, {}]) {
    assertInvalid(
      parseCreateSession({ ...validSheet, rows }),
      "rows",
      "INVALID_ROW_COUNT",
    );
  }
});

test("rejects non-object bodies, extra fields and missing fields", () => {
  const inheritedShelf = Object.assign(Object.create({ shelf: "Inherited" }), {
    id,
    rows: validSheet.rows,
  });

  for (const body of [
    null,
    [],
    "body",
    { ...validSheet, revision: 0 },
    { id },
    inheritedShelf,
  ]) {
    assertInvalid(parseCreateSession(body), "body", "INVALID_FIELDS");
  }
});

test("rejects the whole sheet and returns every row issue with one-based positions", () => {
  const rows = [
    { sku: "Pen-A", expected: 0 },
    { sku: " pen-a ", expected: "4" },
    { sku: "bad sku", expected: null },
    { sku: "BIN", expected: 1, firstCount: 1 },
    { sku: "PAD" },
    [],
  ];
  const result = parseCreateSession({ ...validSheet, rows });

  assert.equal(result.value, null);
  assert.deepEqual(
    result.issues.map(({ field, row, code }) => ({ field, row, code })),
    [
      { field: "sku", row: 2, code: "DUPLICATE_SKU" },
      { field: "expected", row: 2, code: "INVALID_QUANTITY" },
      { field: "sku", row: 3, code: "INVALID_SKU" },
      { field: "expected", row: 3, code: "INVALID_QUANTITY" },
      { field: "rows", row: 4, code: "INVALID_FIELDS" },
      { field: "rows", row: 5, code: "INVALID_FIELDS" },
      { field: "rows", row: 6, code: "INVALID_FIELDS" },
    ],
  );
  assert.ok(
    result.issues.every(
      ({ message }) => typeof message === "string" && message.length > 0,
    ),
  );
});

test("limits shelves by Unicode code point and rejects embedded C0 and C1 controls", () => {
  const longestShelf = "📦".repeat(80);
  assert.equal(
    parseCreateSession({ ...validSheet, shelf: " A " }).value.shelf,
    "A",
  );
  assert.equal(
    parseCreateSession({ ...validSheet, shelf: ` ${longestShelf} ` }).value
      .shelf,
    longestShelf,
  );

  for (const shelf of [
    "",
    "   ",
    1,
    `${longestShelf}b`,
    "A\u0000B",
    "A\u0085B",
    "A\tB",
  ]) {
    assertInvalid(
      parseCreateSession({ ...validSheet, shelf }),
      "shelf",
      "INVALID_SHELF",
    );
  }
});

test("requires canonical lowercase UUID v4 IDs with a valid variant", () => {
  for (const variant of ["8", "9", "a", "b"]) {
    const validId = id.replace("-8a4c-", `-${variant}a4c-`);
    assert.deepEqual(parseSessionId(validId), { value: validId, issues: [] });
  }

  for (const badId of [
    id.toUpperCase(),
    id.replace("-4bd0-", "-5bd0-"),
    id.replace("-8a4c-", "-7a4c-"),
    id.replaceAll("-", ""),
    ` ${id}`,
    `${id}\n`,
    null,
  ]) {
    assertInvalid(parseSessionId(badId), "id", "INVALID_ID");
    assertInvalid(
      parseCreateSession({ ...validSheet, id: badId }),
      "id",
      "INVALID_ID",
    );
  }
});

test("accepts ASCII SKUs of one to thirty-two characters and rejects other formats", () => {
  assert.deepEqual(parseSku(" a "), { value: "A", issues: [] });
  assert.equal(parseSku(`0${"a".repeat(31)}`).value, `0${"A".repeat(31)}`);
  assert.equal(parseSku(" 0012 ").value, "0012");

  for (const sku of [
    "",
    "A".repeat(33),
    "-A",
    "A B",
    "A/B",
    "A\u0000B",
    "ß",
    "K",
    12,
  ]) {
    assertInvalid(parseSku(sku), "sku", "INVALID_SKU");
  }
});

test("accepts explicit zero and 99999 when saving a count", () => {
  for (const quantity of [0, 99999]) {
    const body = { ...validPass, quantity };
    assert.deepEqual(parseSaveQuantity(body), { value: body, issues: [] });
  }
  assert.equal(
    parseSaveQuantity({ ...validPass, quantity: -0 }).value.quantity,
    0,
  );
  assert.equal(
    parseCreateSession({ ...validSheet, rows: [{ sku: "A", expected: -0 }] })
      .value.rows[0].expected,
    0,
  );
});

test("rejects invalid numeric types and ranges for both expected and observed quantities", () => {
  for (const quantity of [
    "0",
    null,
    true,
    false,
    1.5,
    -1,
    100000,
    Infinity,
    NaN,
  ]) {
    assertInvalid(
      parseSaveQuantity({ ...validPass, quantity }),
      "quantity",
      "INVALID_QUANTITY",
    );
    assertInvalid(
      parseCreateSession({
        ...validSheet,
        rows: [{ sku: "A", expected: quantity }],
      }),
      "expected",
      "INVALID_QUANTITY",
    );
  }
});

test("accepts both active phases and the safe revision bounds", () => {
  for (const phase of ["first_count", "recount"]) {
    for (const revision of [0, Number.MAX_SAFE_INTEGER]) {
      const finish = { phase, revision };
      const save = { ...finish, quantity: 0 };
      assert.deepEqual(parseFinishPass(finish), { value: finish, issues: [] });
      assert.deepEqual(parseSaveQuantity(save), { value: save, issues: [] });
    }
  }
});

test("rejects completed phases and invalid revisions on both write inputs", () => {
  for (const phase of ["complete", "FIRST_COUNT", " recount ", "", null]) {
    assertInvalid(
      parseFinishPass({ ...validPass, phase }),
      "phase",
      "INVALID_PHASE",
    );
    assertInvalid(
      parseSaveQuantity({ ...validPass, phase, quantity: 0 }),
      "phase",
      "INVALID_PHASE",
    );
  }

  for (const revision of [
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    "0",
    null,
    false,
  ]) {
    assertInvalid(
      parseFinishPass({ ...validPass, revision }),
      "revision",
      "INVALID_REVISION",
    );
    assertInvalid(
      parseSaveQuantity({ ...validPass, revision, quantity: 0 }),
      "revision",
      "INVALID_REVISION",
    );
  }
});

test("requires exactly the operation fields on save and finish inputs", () => {
  for (const body of [null, [], { revision: 0 }, { ...validPass }]) {
    assertInvalid(parseSaveQuantity(body), "body", "INVALID_FIELDS");
  }
  for (const body of [
    null,
    [],
    { phase: "recount" },
    { ...validPass, quantity: 0 },
  ]) {
    assertInvalid(parseFinishPass(body), "body", "INVALID_FIELDS");
  }
});
