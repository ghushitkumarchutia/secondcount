import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import {
  MongoClient,
  MongoDriverError,
  MongoNetworkTimeoutError,
  MongoServerSelectionError,
} from "mongodb";
import { createApp } from "../src/app.js";
import {
  LOOPBACK_ADDRESS,
  mongoClientOptions,
  readEnvironment,
} from "../src/common/config/env.js";
import { createSessionsModel } from "../src/modules/sessions/sessions.model.js";
import { createSessionsService } from "../src/modules/sessions/sessions.service.js";

const testDatabaseName = `secondcount_api_test_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
const sessionId = "9b5f14b0-9324-4bd0-8a4c-00724cae2225";
const sessionPath = `/api/sessions/${sessionId}`;
const shelf = "Stationery shelf A";
const isoDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const requestIdFormat =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const sampleRows = [
  { sku: "PEN-BLUE", expected: 12, firstCount: 10, recount: 10 },
  { sku: "PEN-BLACK", expected: 8, firstCount: 10, recount: 10 },
  { sku: "PAD-A5", expected: 6, firstCount: 6, recount: null },
  { sku: "TAPE", expected: 5, firstCount: 3, recount: 4 },
  { sku: "CLIP-BOX", expected: 0, firstCount: 0, recount: null },
];

let client;
let database;
let collection;
let model;
let server;
let origin;

async function listenLocal(app) {
  const listener = createServer(app);
  await once(listener.listen(0, LOOPBACK_ADDRESS), "listening");
  return listener;
}

function closeServer(listener) {
  return new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
}

before(async () => {
  client = new MongoClient(readEnvironment().mongoUri, mongoClientOptions);
  await client.connect();

  database = client.db(testDatabaseName);
  collection = database.collection("sessions");
  const checkReady = () => database.command({ ping: 1 });
  await checkReady();

  model = createSessionsModel(collection);
  await model.ensureIndexes();
  server = await listenLocal(
    createApp({ sessionsService: createSessionsService(model), checkReady }),
  );
  origin = `http://${LOOPBACK_ADDRESS}:${server.address().port}`;
});

beforeEach(async () => {
  await collection.deleteMany({});
});

after(async () => {
  try {
    if (server?.listening) {
      await closeServer(server);
    }
  } finally {
    try {
      await database?.dropDatabase();
    } finally {
      await client?.close();
    }
  }
});

function jsonHeaders(headers) {
  return { Origin: origin, "Content-Type": "application/json", ...headers };
}

function send(path, { method = "GET", body, rawBody, headers } = {}) {
  const payload =
    rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  return fetch(`${origin}${path}`, {
    method,
    headers: headers ?? (payload === undefined ? undefined : jsonHeaders()),
    body: payload,
    signal: AbortSignal.timeout(8000),
  });
}

async function sendWithRawHeaders(
  path,
  { base = origin, method = "GET", headers, body } = {},
) {
  const incoming = await new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      `${base}${path}`,
      {
        method,
        headers,
        signal: AbortSignal.timeout(8000),
      },
      resolve,
    );
    outgoing.once("error", reject);
    outgoing.end(body);
  });
  const chunks = [];
  for await (const chunk of incoming) {
    chunks.push(chunk);
  }
  return new Response(Buffer.concat(chunks), {
    status: incoming.statusCode,
    headers: incoming.headers,
  });
}

async function readSuccess(result, status = 200) {
  const response = await result;
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  assert.deepEqual(payload, { data: payload.data });
  return { data: payload.data, headers: response.headers };
}

function request(path, { status = 200, ...options } = {}) {
  return readSuccess(send(path, options), status);
}

async function assertRejection(result, status, code, details = []) {
  const response = await result;
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  assert.deepEqual(Object.keys(payload), ["error"]);
  const { error } = payload;

  assert.deepEqual(
    Object.keys(error).sort(),
    ["code", "message", "requestId", ...details].sort(),
  );
  assert.equal(error.code, code);
  assert.equal(typeof error.message, "string");
  assert.ok(error.message.length > 0);
  assert.match(error.requestId, requestIdFormat);
  assert.equal(response.headers.get("x-request-id"), error.requestId);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return error;
}

function rowPath(id, sku) {
  return `/api/sessions/${id}/rows/${encodeURIComponent(sku)}`;
}

function saveQuantity(id, sku, phase, revision, quantity) {
  return request(rowPath(id, sku), {
    method: "PATCH",
    body: { phase, revision, quantity },
  });
}

function finishPass(id, phase, revision) {
  return request(`/api/sessions/${id}/finish`, {
    method: "POST",
    body: { phase, revision },
  });
}

function testSheet(rows = [{ sku: "PEN-BLUE", expected: 12 }]) {
  return { id: sessionId, shelf, rows };
}

function createSheet(rows) {
  return request("/api/sessions", {
    method: "POST",
    body: testSheet(rows),
    status: 201,
  });
}

function coordinateWrites(t, goesFirst) {
  const updateAtRevision = model.updateAtRevision;
  const bothReady = Promise.withResolvers();
  const firstFinished = Promise.withResolvers();
  const snapshots = [];
  let deadline;

  t.mock.method(model, "updateAtRevision", async (session, change) => {
    snapshots.push({
      id: session._id,
      phase: session.phase,
      revision: session.revision,
    });
    if (snapshots.length === 1) {
      deadline = setTimeout(
        () => bothReady.reject(new Error("Both writes must reach MongoDB.")),
        3000,
      ).unref();
    } else if (snapshots.length === 2) {
      clearTimeout(deadline);
      bothReady.resolve();
    }
    await bothReady.promise;

    if (!goesFirst(change)) {
      await firstFinished.promise;
      return updateAtRevision(session, change);
    }

    try {
      return await updateAtRevision(session, change);
    } finally {
      firstFinished.resolve();
    }
  });

  return snapshots;
}

function activeView(common, phase, revision, rows) {
  return {
    ...common,
    phase,
    revision,
    progress: {
      counted: rows.filter(({ quantity }) => quantity !== null).length,
      total: rows.length,
    },
    rows,
  };
}

test("reports real MongoDB readiness and serves an empty recent list", async () => {
  const health = await request("/api/health");
  const sessions = await request("/api/sessions");

  assert.deepEqual(health.data, { status: "ready" });
  assert.deepEqual(sessions.data, []);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(sessions.headers.get("cache-control"), "no-store");
  assert.match(health.headers.get("x-request-id"), /^[0-9a-f-]{36}$/u);
  assert.match(sessions.headers.get("x-request-id"), /^[0-9a-f-]{36}$/u);
  assert.notEqual(
    health.headers.get("x-request-id"),
    sessions.headers.get("x-request-id"),
  );
  assert.equal(sessions.headers.get("etag"), null);
});

test("persists the sample, keeps both active passes blind and reopens the completed report", async () => {
  const itemPath = `/api/sessions/${sessionId}`;
  const { data: created, headers } = await request("/api/sessions", {
    method: "POST",
    status: 201,
    body: {
      id: sessionId,
      shelf: ` ${shelf} `,
      rows: sampleRows.map(({ sku, expected }) => ({
        sku: ` ${sku.toLowerCase()} `,
        expected,
      })),
    },
  });
  const common = { id: sessionId, shelf, createdAt: created.createdAt };
  const firstRows = sampleRows.map(({ sku }) => ({ sku, quantity: null }));

  assert.equal(headers.get("location"), itemPath);
  assert.match(created.createdAt, isoDate);
  assert.deepEqual(created, activeView(common, "first_count", 0, firstRows));
  assert.deepEqual((await request(itemPath)).data, created);
  assert.deepEqual(await collection.findOne({ _id: sessionId }), {
    _id: sessionId,
    shelf,
    phase: "first_count",
    revision: 0,
    createdAt: new Date(created.createdAt),
    completedAt: null,
    rows: sampleRows.map(({ sku, expected }) => ({
      sku,
      expected,
      firstCount: null,
      recount: null,
    })),
  });

  for (const [revision, index] of [4, 0, 1, 2, 3].entries()) {
    const { sku, firstCount } = sampleRows[index];
    const { data } = await saveQuantity(
      sessionId,
      sku,
      "first_count",
      revision,
      firstCount,
    );
    firstRows[index] = { sku, quantity: firstCount };
    assert.deepEqual(
      data,
      activeView(common, "first_count", revision + 1, firstRows),
    );

    if (revision === 0) {
      const stored = await collection.findOne({ _id: sessionId });
      assert.deepEqual(stored.rows[4], {
        sku: "CLIP-BOX",
        expected: 0,
        firstCount: 0,
        recount: null,
      });
      assert.equal(stored.revision, 1);
      assert.deepEqual((await request(itemPath)).data, data);
    }
  }

  const recountRows = [
    { sku: "PEN-BLUE", quantity: null },
    { sku: "PEN-BLACK", quantity: null },
    { sku: "TAPE", quantity: null },
  ];
  const { data: firstFinished } = await finishPass(sessionId, "first_count", 5);
  assert.deepEqual(
    firstFinished,
    activeView(common, "recount", 6, recountRows),
  );
  assert.deepEqual((await request(itemPath)).data, firstFinished);

  const { data: savedRecount } = await saveQuantity(
    sessionId,
    "TAPE",
    "recount",
    6,
    4,
  );
  recountRows[2] = { sku: "TAPE", quantity: 4 };
  const partialRecount = activeView(common, "recount", 7, recountRows);
  assert.deepEqual(savedRecount, partialRecount);
  assert.deepEqual((await request(itemPath)).data, partialRecount);

  for (const [index, sku] of ["PEN-BLUE", "PEN-BLACK"].entries()) {
    const { data } = await saveQuantity(
      sessionId,
      sku,
      "recount",
      7 + index,
      10,
    );
    recountRows[index] = { sku, quantity: 10 };
    assert.deepEqual(
      data,
      activeView(common, "recount", 8 + index, recountRows),
    );
  }

  const { data: report } = await finishPass(sessionId, "recount", 9);
  assert.match(report.completedAt, isoDate);
  assert.ok(new Date(report.completedAt) >= new Date(common.createdAt));
  assert.deepEqual(report, {
    ...common,
    phase: "complete",
    revision: 10,
    completedAt: report.completedAt,
    summary: {
      matched: 2,
      confirmedDifferences: 2,
      verifyManually: 1,
      shortageUnits: 2,
      surplusUnits: 2,
    },
    rows: [
      { ...sampleRows[3], outcome: "verify_manually", delta: null },
      { ...sampleRows[0], outcome: "confirmed_difference", delta: -2 },
      { ...sampleRows[1], outcome: "confirmed_difference", delta: 2 },
      { ...sampleRows[2], outcome: "matched", delta: null },
      { ...sampleRows[4], outcome: "matched", delta: null },
    ],
  });
  assert.deepEqual((await request(itemPath)).data, report);
  assert.deepEqual(await collection.findOne({ _id: sessionId }), {
    _id: sessionId,
    shelf,
    phase: "complete",
    revision: 10,
    createdAt: new Date(created.createdAt),
    completedAt: new Date(report.completedAt),
    rows: sampleRows,
  });
});

test("completes an all-match first pass with a saved zero and no recount", async () => {
  const { data: created } = await request("/api/sessions", {
    method: "POST",
    status: 201,
    body: { id: sessionId, shelf, rows: [{ sku: "0012", expected: 0 }] },
  });
  const common = { id: sessionId, shelf, createdAt: created.createdAt };
  assert.deepEqual(
    created,
    activeView(common, "first_count", 0, [{ sku: "0012", quantity: null }]),
  );

  const { data: saved } = await saveQuantity(
    sessionId,
    "0012",
    "first_count",
    0,
    0,
  );
  assert.deepEqual(
    saved,
    activeView(common, "first_count", 1, [{ sku: "0012", quantity: 0 }]),
  );

  const { data: report } = await finishPass(sessionId, "first_count", 1);
  assert.match(report.completedAt, isoDate);
  assert.deepEqual(report, {
    ...common,
    phase: "complete",
    revision: 2,
    completedAt: report.completedAt,
    summary: {
      matched: 1,
      confirmedDifferences: 0,
      verifyManually: 0,
      shortageUnits: 0,
      surplusUnits: 0,
    },
    rows: [
      {
        sku: "0012",
        expected: 0,
        firstCount: 0,
        recount: null,
        outcome: "matched",
        delta: null,
      },
    ],
  });
  assert.deepEqual((await request(`/api/sessions/${sessionId}`)).data, report);
  const stored = await collection.findOne({ _id: sessionId });
  assert.equal(stored.phase, "complete");
  assert.equal(stored.revision, 2);
  assert.deepEqual(stored.rows, [
    { sku: "0012", expected: 0, firstCount: 0, recount: null },
  ]);
});

test("lists only the newest twenty summaries in the indexed order", async () => {
  const sessions = Array.from({ length: 22 }, (_, index) => ({
    _id: `9b5f14b0-9324-4bd0-8a4c-${String(index).padStart(12, "0")}`,
    shelf: `Shelf ${index}`,
    phase: "first_count",
    revision: 0,
    createdAt: new Date(Date.UTC(2026, 11, 24, 12, Math.floor(index / 2))),
    completedAt: null,
    rows: [{ sku: "0012", expected: 0, firstCount: null, recount: null }],
  }));
  await collection.insertMany(sessions);

  const indexes = await collection.indexes();
  assert.ok(indexes.some(({ key }) => key.createdAt === -1 && key._id === -1));
  const { data } = await request("/api/sessions");
  const expected = sessions
    .slice(2)
    .reverse()
    .map(({ _id, shelf, phase, createdAt }) => ({
      id: _id,
      shelf,
      phase,
      createdAt: createdAt.toISOString(),
    }));
  assert.deepEqual(data, expected);
});

test("T3 enforces the raw Host and exact mutation Origin", async () => {
  const localHost = new URL(origin).host;
  const devHost = `${LOOPBACK_ADDRESS}:5173`;
  const body = JSON.stringify(testSheet());
  const contentHeaders = [
    "Content-Type",
    "application/json",
    "Content-Length",
    String(Buffer.byteLength(body)),
  ];

  for (const hostHeaders of [
    ["Host", "other.example", "X-Forwarded-Host", localHost],
    ["Host", localHost, "Host", "other.example"],
    ["Host", devHost],
  ]) {
    await assertRejection(
      sendWithRawHeaders("/api/sessions", {
        method: "POST",
        headers: [...hostHeaders, "Origin", origin, ...contentHeaders],
        body,
      }),
      403,
      "HOST_NOT_ALLOWED",
    );
  }

  for (const otherOrigin of [
    undefined,
    "null",
    "http://other.example",
    `http://${devHost}`,
  ]) {
    const headers = { "Content-Type": "application/json" };
    if (otherOrigin !== undefined) {
      headers.Origin = otherOrigin;
    }
    await assertRejection(
      send("/api/sessions", { method: "POST", rawBody: body, headers }),
      403,
      "ORIGIN_NOT_ALLOWED",
    );
  }

  assert.equal(await collection.countDocuments(), 0);
  assert.deepEqual((await request("/api/sessions")).data, []);
});

test("T3 accepts the configured Vite Host and matching Origin in development mode", async (t) => {
  const devServer = await listenLocal(
    createApp({
      sessionsService: createSessionsService(model),
      checkReady: () => database.command({ ping: 1 }),
      dev: true,
    }),
  );
  t.after(() => closeServer(devServer));

  const base = `http://${LOOPBACK_ADDRESS}:${devServer.address().port}`;
  const devHost = `${LOOPBACK_ADDRESS}:5173`;
  const body = JSON.stringify(testSheet());
  const headers = {
    Host: devHost,
    "Content-Type": "application/json",
    "Content-Length": String(Buffer.byteLength(body)),
  };

  await assertRejection(
    sendWithRawHeaders("/api/sessions", {
      base,
      method: "POST",
      headers: { ...headers, Origin: base },
      body,
    }),
    403,
    "ORIGIN_NOT_ALLOWED",
  );
  assert.equal(await collection.countDocuments(), 0);

  const accepted = await readSuccess(
    sendWithRawHeaders("/api/sessions", {
      base,
      method: "POST",
      headers: { ...headers, Origin: `http://${devHost}` },
      body,
    }),
    201,
  );
  assert.equal(accepted.headers.get("location"), sessionPath);
  assert.equal(accepted.headers.get("access-control-allow-origin"), null);
  assert.equal(await collection.countDocuments(), 1);
});

test("T3 rejects invalid JSON, request fields, and unsupported media without inserting anything", async () => {
  const body = JSON.stringify(testSheet());
  const maxBytes = 32 * 1024;
  const boundaryBody = body + " ".repeat(maxBytes - Buffer.byteLength(body));

  await assertRejection(
    send("/api/sessions", { method: "POST", rawBody: "{" }),
    400,
    "INVALID_INPUT",
  );
  const extraField = await assertRejection(
    send("/api/sessions", {
      method: "POST",
      body: { ...testSheet(), revision: 3 },
    }),
    400,
    "INVALID_INPUT",
    ["issues"],
  );
  assert.equal(extraField.issues[0].field, "body");
  assert.equal(extraField.issues[0].code, "INVALID_FIELDS");

  const invalidRows = await assertRejection(
    send("/api/sessions", {
      method: "POST",
      body: testSheet([
        { sku: "PEN-BLUE", expected: 12 },
        { sku: " pen-blue ", expected: 12 },
      ]),
    }),
    400,
    "INVALID_INPUT",
    ["issues"],
  );
  assert.equal(invalidRows.issues[0].row, 2);
  assert.equal(invalidRows.issues[0].code, "DUPLICATE_SKU");

  for (const headers of [
    jsonHeaders({ "Content-Type": "text/plain" }),
    jsonHeaders({ "Content-Type": "application/json; charset=iso-8859-1" }),
    jsonHeaders({ "Content-Encoding": "gzip" }),
  ]) {
    await assertRejection(
      send("/api/sessions", { method: "POST", rawBody: body, headers }),
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  }
  await assertRejection(
    send("/api/sessions", { method: "POST", rawBody: `${boundaryBody} ` }),
    413,
    "BODY_TOO_LARGE",
  );
  assert.equal(await collection.countDocuments(), 0);
  assert.deepEqual((await request("/api/sessions")).data, []);

  const accepted = await request("/api/sessions", {
    method: "POST",
    rawBody: boundaryBody,
    status: 201,
  });
  assert.equal(accepted.data.id, sessionId);
  assert.equal(await collection.countDocuments(), 1);
});

test("T3 distinguishes invalid identifiers, malformed URLs, missing sessions, and unknown routes", async () => {
  const invalidId = await assertRejection(
    send("/api/sessions/invalid-id"),
    400,
    "INVALID_INPUT",
    ["issues"],
  );
  assert.equal(invalidId.issues[0].field, "id");
  assert.equal(invalidId.issues[0].code, "INVALID_ID");
  await assertRejection(send("/api/sessions/%ZZ"), 400, "INVALID_INPUT");
  await assertRejection(send(sessionPath), 404, "SESSION_NOT_FOUND");
  await assertRejection(send("/api/unknown"), 404, "ROUTE_NOT_FOUND");
  await assertRejection(
    send(`${sessionPath}/finish`, {
      method: "POST",
      body: { phase: "first_count", revision: 0 },
    }),
    404,
    "SESSION_NOT_FOUND",
  );
  assert.equal(await collection.countDocuments(), 0);
});

test("T3 returns HEAD headers, the allowed methods, and local security headers", async () => {
  const { headers } = await request("/api/sessions");
  const head = await send("/api/sessions", {
    method: "HEAD",
    headers: { "X-Request-Id": "client-supplied" },
  });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  for (const header of [
    "cache-control",
    "content-type",
    "content-length",
    "content-security-policy",
  ]) {
    assert.equal(head.headers.get(header), headers.get(header));
  }
  assert.match(head.headers.get("x-request-id"), requestIdFormat);
  assert.notEqual(
    head.headers.get("x-request-id"),
    headers.get("x-request-id"),
  );
  const csp = head.headers.get("content-security-policy");
  assert.match(csp, /default-src 'self'/u);
  assert.match(csp, /frame-ancestors 'none'/u);
  assert.doesNotMatch(csp, /upgrade-insecure-requests/u);
  assert.equal(head.headers.get("strict-transport-security"), null);
  assert.equal(head.headers.get("x-frame-options"), "DENY");
  assert.equal(head.headers.get("access-control-allow-origin"), null);

  for (const [path, allow] of [
    ["/api/health", "GET, HEAD"],
    ["/api/sessions", "GET, HEAD, POST"],
    [sessionPath, "GET, HEAD"],
    [rowPath(sessionId, "PEN-BLUE"), "PATCH"],
    [`${sessionPath}/finish`, "POST"],
  ]) {
    const rejected = await send(path, {
      method: "OPTIONS",
      headers: { Origin: origin },
    });
    assert.equal(rejected.headers.get("allow"), allow);
    assert.equal(rejected.headers.get("access-control-allow-origin"), null);
    await assertRejection(rejected, 405, "METHOD_NOT_ALLOWED");
  }
});

test("T3 maps transient driver failures and unexpected exceptions to safe, correlated errors", async (t) => {
  const marker = "private-test-storage-error";
  const driverFailure = (type) =>
    Object.setPrototypeOf(new Error(marker), type.prototype);
  const checkoutTimeout = Object.defineProperty(
    driverFailure(MongoDriverError),
    "name",
    {
      value: "MongoWaitQueueTimeoutError",
    },
  );
  let failure;
  t.mock.method(model, "listRecent", async () => {
    throw failure;
  });
  const log = t.mock.method(console, "log", () => {});

  for (const [cause, status, code] of [
    [driverFailure(MongoNetworkTimeoutError), 503, "DATABASE_UNAVAILABLE"],
    [driverFailure(MongoServerSelectionError), 503, "DATABASE_UNAVAILABLE"],
    [checkoutTimeout, 503, "DATABASE_UNAVAILABLE"],
    [new Error(marker), 500, "INTERNAL_ERROR"],
  ]) {
    failure = cause;
    const error = await assertRejection(
      send(`/api/sessions?shelf=${marker}`),
      status,
      code,
    );
    assert.ok(!error.message.includes(marker));
    const [line] = log.mock.calls.at(-1).arguments;
    assert.ok(!line.includes(marker));
    const event = JSON.parse(line);
    assert.equal(event.requestId, error.requestId);
    assert.equal(event.route, "/api/sessions");
    assert.equal(event.status, status);
    assert.equal(event.severity, "error");
    assert.equal(event.errorCode, code);
    assert.ok(event.elapsedMs >= 0);
  }
  assert.equal(await collection.countDocuments(), 0);
});

test("T4 rejects incomplete passes, invalid counts, ineligible SKUs, and closed writes without changing stored state", async () => {
  await createSheet([
    { sku: "MATCH", expected: 0 },
    { sku: "PEN-BLUE", expected: 12 },
  ]);
  const stored = () => collection.findOne({ _id: sessionId });
  const finish = (phase, revision) =>
    send(`${sessionPath}/finish`, {
      method: "POST",
      body: { phase, revision },
    });
  const save = (sku, phase, revision, quantity) =>
    send(rowPath(sessionId, sku), {
      method: "PATCH",
      body: { phase, revision, quantity },
    });

  const fresh = await stored();
  const missingFirst = await assertRejection(
    finish("first_count", 0),
    409,
    "PASS_INCOMPLETE",
    ["missingSkus"],
  );
  assert.deepEqual(missingFirst.missingSkus, ["MATCH", "PEN-BLUE"]);
  await assertRejection(save("ABSENT", "recount", 0, 1), 409, "STALE_SESSION");
  await assertRejection(
    save("ABSENT", "first_count", 0, 1),
    404,
    "SKU_NOT_FOUND",
  );
  const invalidCount = await assertRejection(
    save("MATCH", "first_count", 0, "0"),
    400,
    "INVALID_INPUT",
    ["issues"],
  );
  assert.equal(invalidCount.issues[0].field, "quantity");
  assert.deepEqual(await stored(), fresh);

  await saveQuantity(sessionId, "MATCH", "first_count", 0, 0);
  await saveQuantity(sessionId, "PEN-BLUE", "first_count", 1, 10);
  await finishPass(sessionId, "first_count", 2);
  const waitingForRecount = await stored();

  await assertRejection(
    save("MATCH", "recount", 3, 0),
    409,
    "SKU_NOT_IN_RECOUNT",
  );
  const missingRecount = await assertRejection(
    finish("recount", 3),
    409,
    "PASS_INCOMPLETE",
    ["missingSkus"],
  );
  assert.deepEqual(missingRecount.missingSkus, ["PEN-BLUE"]);
  assert.deepEqual(await stored(), waitingForRecount);

  await saveQuantity(sessionId, "PEN-BLUE", "recount", 3, 10);
  const completed = await finishPass(sessionId, "recount", 4);
  const locked = await stored();
  await assertRejection(
    save("ABSENT", "first_count", 0, 99),
    409,
    "SESSION_COMPLETE",
  );
  await assertRejection(finish("recount", 4), 409, "SESSION_COMPLETE");
  assert.deepEqual(await stored(), locked);
  assert.deepEqual((await request(sessionPath)).data, completed.data);
});

for (const [scope, otherSku] of [
  ["the same SKU", "PEN-BLUE"],
  ["different SKUs", "PEN-BLACK"],
]) {
  test(`T5 accepts only one write at the same revision for ${scope}`, async (t) => {
    const { data: created } = await createSheet([
      { sku: "PEN-BLUE", expected: 12 },
      { sku: "PEN-BLACK", expected: 8 },
    ]);
    const initial = await collection.findOne({ _id: sessionId });
    const snapshots = coordinateWrites(t, (change) => change.quantity === 10);
    const write = (sku, quantity) =>
      send(rowPath(sessionId, sku), {
        method: "PATCH",
        body: { phase: "first_count", revision: 0, quantity },
      });

    const [first, second] = await Promise.all([
      write("PEN-BLUE", 10),
      write(otherSku, 7),
    ]);
    const { data: accepted } = await readSuccess(first);
    await assertRejection(second, 409, "STALE_SESSION");

    const initialVersion = { id: sessionId, phase: "first_count", revision: 0 };
    assert.deepEqual(snapshots, [initialVersion, initialVersion]);
    const common = { id: sessionId, shelf, createdAt: created.createdAt };
    assert.deepEqual(
      accepted,
      activeView(common, "first_count", 1, [
        { sku: "PEN-BLUE", quantity: 10 },
        { sku: "PEN-BLACK", quantity: null },
      ]),
    );

    const expected = {
      ...initial,
      revision: 1,
      rows: [{ ...initial.rows[0], firstCount: 10 }, initial.rows[1]],
    };
    assert.deepEqual(await collection.findOne({ _id: sessionId }), expected);
    await assertRejection(write("PEN-BLUE", 10), 409, "STALE_SESSION");
    await assertRejection(write(otherSku, 7), 409, "STALE_SESSION");
    assert.deepEqual(await collection.findOne({ _id: sessionId }), expected);
    assert.deepEqual((await request(sessionPath)).data, accepted);
  });
}

for (const winner of ["finish", "correction"]) {
  test(`T5 keeps the phase and counts consistent when ${winner} wins the race`, async (t) => {
    await createSheet();
    await saveQuantity(sessionId, "PEN-BLUE", "first_count", 0, 12);
    const initial = await collection.findOne({ _id: sessionId });
    const finishWins = winner === "finish";
    const snapshots = coordinateWrites(
      t,
      (change) => "phase" in change === finishWins,
    );
    const [finishResponse, correctionResponse] = await Promise.all([
      send(`${sessionPath}/finish`, {
        method: "POST",
        body: { phase: "first_count", revision: 1 },
      }),
      send(rowPath(sessionId, "PEN-BLUE"), {
        method: "PATCH",
        body: { phase: "first_count", revision: 1, quantity: 10 },
      }),
    ]);

    const { data: accepted } = await readSuccess(
      finishWins ? finishResponse : correctionResponse,
    );
    await assertRejection(
      finishWins ? correctionResponse : finishResponse,
      409,
      "STALE_SESSION",
    );
    const initialVersion = { id: sessionId, phase: "first_count", revision: 1 };
    assert.deepEqual(snapshots, [initialVersion, initialVersion]);

    const phase = finishWins ? "complete" : "first_count";
    const firstCount = finishWins ? 12 : 10;
    const stored = await collection.findOne({ _id: sessionId });
    assert.equal(accepted.phase, phase);
    assert.equal(accepted.revision, 2);
    if (finishWins) {
      assert.match(accepted.completedAt, isoDate);
      assert.deepEqual(accepted.rows, [
        {
          sku: "PEN-BLUE",
          expected: 12,
          firstCount: 12,
          recount: null,
          outcome: "matched",
          delta: null,
        },
      ]);
    } else {
      assert.deepEqual(accepted.rows, [{ sku: "PEN-BLUE", quantity: 10 }]);
    }
    assert.deepEqual(stored, {
      ...initial,
      phase,
      revision: 2,
      completedAt: finishWins ? new Date(accepted.completedAt) : null,
      rows: [{ ...initial.rows[0], firstCount }],
    });
    assert.deepEqual((await request(sessionPath)).data, accepted);
  });
}

test("T6 makes concurrent creation and later replays idempotent across phases", async () => {
  const normalized = testSheet([
    { sku: "PEN-BLUE", expected: 12 },
    { sku: "MATCH", expected: 0 },
  ]);
  const input = {
    ...normalized,
    shelf: ` ${normalized.shelf} `,
    rows: [{ sku: " pen-blue ", expected: 12 }, normalized.rows[1]],
  };
  const create = (body) => send("/api/sessions", { method: "POST", body });
  const stored = () => collection.findOne({ _id: sessionId });

  const responses = await Promise.all([create(input), create(input)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
  const created = await readSuccess(
    responses.find(({ status }) => status === 201),
    201,
  );
  const replayed = await readSuccess(
    responses.find(({ status }) => status === 200),
  );
  assert.equal(created.headers.get("location"), sessionPath);
  assert.deepEqual(replayed.data, created.data);
  assert.equal(created.data.phase, "first_count");
  assert.equal(created.data.revision, 0);
  assert.equal(await collection.countDocuments(), 1);

  await saveQuantity(sessionId, "PEN-BLUE", "first_count", 0, 10);
  await saveQuantity(sessionId, "MATCH", "first_count", 1, 0);
  const recount = await finishPass(sessionId, "first_count", 2);
  const beforeRecountReplay = await stored();
  const afterRecountReplay = await readSuccess(create(normalized));
  assert.deepEqual(afterRecountReplay.data, recount.data);
  assert.deepEqual(afterRecountReplay.data.rows, [
    { sku: "PEN-BLUE", quantity: null },
  ]);
  assert.equal(afterRecountReplay.data.revision, 3);
  await assertRejection(
    create({
      ...normalized,
      rows: [{ sku: "PEN-BLUE", expected: 13 }, normalized.rows[1]],
    }),
    409,
    "CREATE_ID_REUSED",
  );
  assert.deepEqual(await stored(), beforeRecountReplay);

  await saveQuantity(sessionId, "PEN-BLUE", "recount", 3, 10);
  const complete = await finishPass(sessionId, "recount", 4);
  const beforeCompleteReplay = await stored();
  assert.deepEqual((await readSuccess(create(input))).data, complete.data);
  await assertRejection(
    create({ ...normalized, rows: [...normalized.rows].reverse() }),
    409,
    "CREATE_ID_REUSED",
  );
  assert.deepEqual(await stored(), beforeCompleteReplay);
  assert.equal(beforeCompleteReplay.revision, 5);
  assert.equal(await collection.countDocuments(), 1);
});
