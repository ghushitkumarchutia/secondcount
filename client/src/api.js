class ApiError extends Error {
  constructor(message, { status = 0, code, requestId, issues = [] }) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.issues = issues;
  }
}

function matchesSession(value, id) {
  if (value?.id !== id || !Number.isSafeInteger(value.revision)) return false;
  if (value.phase !== "first_count") {
    return value.phase === "recount" || value.phase === "complete";
  }
  return (
    Array.isArray(value.rows) &&
    value.rows.length > 0 &&
    value.progress?.total === value.rows.length &&
    Number.isInteger(value.progress.counted) &&
    value.rows.every(
      (row) =>
        typeof row?.sku === "string" &&
        (row.quantity === null || Number.isInteger(row.quantity)),
    )
  );
}

async function request(path, { method = "GET", body, signal, accepts } = {}) {
  const deadline = AbortSignal.timeout(15000);
  const headers = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  try {
    const response = await fetch("/api" + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      mode: "same-origin",
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    const payload = await response.json().catch(() => null);
    const requestId = response.headers.get("X-Request-Id");
    if (
      !response.ok ||
      payload?.data == null ||
      (accepts && !accepts(payload.data))
    ) {
      const error = response.ok ? undefined : payload?.error;
      throw new ApiError(
        error?.message ?? "The local API returned an unreadable response.",
        {
          status: response.status,
          code: error?.code ?? "INVALID_RESPONSE",
          requestId: error?.requestId ?? requestId,
          issues: error?.issues,
        },
      );
    }
    return payload.data;
  } catch (error) {
    if (signal?.aborted || error instanceof ApiError) {
      throw error;
    }
    if (deadline.aborted) {
      throw new ApiError("The request took longer than 15 seconds.", {
        code: "TIMEOUT",
      });
    }
    throw new ApiError(
      "Could not reach SecondCount. Check the local API connection.",
      { code: "NETWORK_ERROR" },
    );
  }
}

export function needsVerification(error) {
  return (
    error.status === 0 ||
    error.status >= 500 ||
    error.code === "INVALID_RESPONSE"
  );
}

export function listSessions(signal) {
  return request("/sessions", { signal, accepts: Array.isArray });
}

export function createSession(sheet, signal) {
  return request("/sessions", {
    method: "POST",
    body: sheet,
    signal,
    accepts: (data) => matchesSession(data, sheet.id),
  });
}

export function getSession(id, signal) {
  return request("/sessions/" + encodeURIComponent(id), {
    signal,
    accepts: (data) => matchesSession(data, id),
  });
}

export function saveQuantity(session, sku, quantity, signal) {
  const { id, phase, revision } = session;
  return request(
    "/sessions/" + encodeURIComponent(id) + "/rows/" + encodeURIComponent(sku),
    {
      method: "PATCH",
      body: { phase, revision, quantity },
      signal,
      accepts: (data) =>
        matchesSession(data, id) &&
        data.phase === phase &&
        data.revision === revision + 1 &&
        data.rows.some((row) => row.sku === sku && row.quantity === quantity),
    },
  );
}
