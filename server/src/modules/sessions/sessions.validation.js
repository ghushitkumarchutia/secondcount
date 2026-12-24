import { isActivePhase } from "./sessions.domain.js";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SKU_FORMAT = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/u;

function issue(field, code, message, row) {
  const details = { field, code, message };

  if (row !== undefined) {
    details.row = row;
  }

  return details;
}

function result(value, issues) {
  return { value: issues.length === 0 ? value : null, issues };
}

function hasExactFields(value, fields) {
  if (value === null || typeof value !== "object") {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }

  const keys = Object.keys(value);
  return (
    keys.length === fields.length &&
    keys.every((field) => fields.includes(field))
  );
}

function invalidFields(fields, row) {
  return issue(
    row === undefined ? "body" : "rows",
    "INVALID_FIELDS",
    `Provide an object with these fields only (${fields.join(", ")}).`,
    row,
  );
}

function normalizeShelf(value) {
  if (typeof value !== "string") {
    return null;
  }

  const shelf = value.trim();
  let length = 0;

  for (const character of shelf) {
    const codePoint = character.codePointAt(0);
    length += 1;

    if (
      length > 80 ||
      codePoint < 0x20 ||
      (codePoint >= 0x7f && codePoint <= 0x9f)
    ) {
      return null;
    }
  }

  return length > 0 ? shelf : null;
}

function normalizeSku(value) {
  if (typeof value !== "string") {
    return null;
  }

  const sku = value.trim();
  return SKU_FORMAT.test(sku) ? sku.toUpperCase() : null;
}

function invalidSku(row) {
  return issue(
    "sku",
    "INVALID_SKU",
    "Enter a SKU of 1–32 ASCII characters starting with a letter or digit. Periods, underscores and hyphens are allowed after the first character.",
    row,
  );
}

function normalizeQuantity(value) {
  if (!Number.isInteger(value) || value < 0 || value > 99999) {
    return null;
  }

  return Math.max(0, value);
}

function invalidQuantity(field, row) {
  return issue(
    field,
    "INVALID_QUANTITY",
    "Enter a whole number from 0 to 99999.",
    row,
  );
}

export function parseSessionId(value) {
  if (typeof value !== "string" || !UUID_V4.test(value)) {
    return result(null, [
      issue("id", "INVALID_ID", "Use a lowercase UUID v4 for the session ID."),
    ]);
  }

  return result(value, []);
}

export function parseSku(value) {
  const sku = normalizeSku(value);
  return result(sku, sku === null ? [invalidSku()] : []);
}

function parseRows(input, issues) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 50) {
    issues.push(
      issue(
        "rows",
        "INVALID_ROW_COUNT",
        "Provide between 1 and 50 stock rows.",
      ),
    );
    return [];
  }

  const rows = [];
  const seenSkus = new Set();
  const fields = ["sku", "expected"];

  for (const [index, inputRow] of input.entries()) {
    const row = index + 1;
    if (!hasExactFields(inputRow, fields)) {
      issues.push(invalidFields(fields, row));
      continue;
    }

    const sku = normalizeSku(inputRow.sku);
    const expected = normalizeQuantity(inputRow.expected);
    if (sku === null) {
      issues.push(invalidSku(row));
    } else if (seenSkus.has(sku)) {
      issues.push(
        issue(
          "sku",
          "DUPLICATE_SKU",
          "Each SKU can appear only once on the sheet.",
          row,
        ),
      );
    } else {
      seenSkus.add(sku);
    }

    if (expected === null) {
      issues.push(invalidQuantity("expected", row));
    }

    if (sku !== null && expected !== null) {
      rows.push({ sku, expected });
    }
  }

  return rows;
}

export function parseCreateSession(body) {
  const fields = ["id", "shelf", "rows"];
  if (!hasExactFields(body, fields)) {
    return result(null, [invalidFields(fields)]);
  }

  const { value: id, issues } = parseSessionId(body.id);
  const shelf = normalizeShelf(body.shelf);
  if (shelf === null) {
    issues.push(
      issue(
        "shelf",
        "INVALID_SHELF",
        "Enter a shelf label of 1–80 characters without control characters.",
      ),
    );
  }

  const rows = parseRows(body.rows, issues);
  return result({ id, shelf, rows }, issues);
}

function readPass(body, issues) {
  const { phase, revision } = body;

  if (!isActivePhase(phase)) {
    issues.push(
      issue("phase", "INVALID_PHASE", "Use the first_count or recount phase."),
    );
  }

  if (!Number.isSafeInteger(revision) || revision < 0) {
    issues.push(
      issue(
        "revision",
        "INVALID_REVISION",
        "Use a nonnegative safe integer for the revision.",
      ),
    );
  }

  return { phase, revision: revision === 0 ? 0 : revision };
}

export function parseSaveQuantity(body) {
  const fields = ["phase", "revision", "quantity"];
  if (!hasExactFields(body, fields)) {
    return result(null, [invalidFields(fields)]);
  }

  const issues = [];
  const pass = readPass(body, issues);
  const quantity = normalizeQuantity(body.quantity);
  if (quantity === null) {
    issues.push(invalidQuantity("quantity"));
  }

  return result({ ...pass, quantity }, issues);
}

export function parseFinishPass(body) {
  const fields = ["phase", "revision"];
  if (!hasExactFields(body, fields)) {
    return result(null, [invalidFields(fields)]);
  }

  const issues = [];
  return result(readPass(body, issues), issues);
}
