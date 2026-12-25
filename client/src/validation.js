const skuPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/u;
const controlCharacters = /\p{Cc}/u;

export function isSessionId(value) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      value,
    )
  );
}

export function normalizeShelf(value) {
  if (typeof value !== "string") {
    return null;
  }

  const shelf = value.trim();
  if (!shelf || [...shelf].length > 80 || controlCharacters.test(shelf)) {
    return null;
  }
  return shelf;
}

export function parseQuantity(value) {
  if (typeof value !== "string") {
    return null;
  }

  const digits = value.trim();
  return /^[0-9]{1,5}$/u.test(digits) ? Number(digits) : null;
}

function normalizeSku(value) {
  const sku = value.trim();
  return skuPattern.test(sku) ? sku.toUpperCase() : null;
}

function invalidSheet(message) {
  return { rows: [], issues: [{ field: "rows", message }] };
}

export function parseSheet(text) {
  if (typeof text !== "string" || text === "") {
    return invalidSheet("Paste at least one stock row.");
  }
  if (text.length > 16384) {
    return invalidSheet("Paste up to 16,384 characters at a time.");
  }

  const lines = text.replace(/\r\n?/gu, "\n").replace(/\n$/u, "").split("\n");
  if (lines.length > 50) {
    return invalidSheet("Limit the sheet to 50 rows.");
  }

  const issues = [];
  const firstRowBySku = new Map();
  const rows = lines.map((line, index) => {
    const row = index + 1;
    const cells = line.split("\t");
    if (line.trim() === "") {
      issues.push({ field: "rows", row, message: "Remove this blank row." });
      return { sku: null, expected: null };
    }
    if (cells.length !== 2) {
      issues.push({
        field: "rows",
        row,
        message: "Use exactly two tab-separated cells.",
      });
      return { sku: null, expected: null };
    }

    const sku = normalizeSku(cells[0]);
    const expected = parseQuantity(cells[1]);
    if (row === 1 && sku === "SKU" && expected === null) {
      issues.push({ field: "rows", row, message: "Remove the header row." });
      return { sku, expected };
    }

    if (sku === null) {
      issues.push({
        field: "sku",
        row,
        message:
          "Use 1–32 letters, digits, dots, hyphens or underscores. Start with a letter or digit.",
      });
    } else if (firstRowBySku.has(sku)) {
      issues.push({
        field: "sku",
        row,
        message: "This SKU also appears on row " + firstRowBySku.get(sku) + ".",
      });
    } else {
      firstRowBySku.set(sku, row);
    }

    if (expected === null) {
      issues.push({
        field: "expected",
        row,
        message: "Enter one to five digits for the expected quantity.",
      });
    }

    return { sku, expected };
  });

  return { rows, issues };
}
