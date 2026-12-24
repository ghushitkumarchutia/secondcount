import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { MongoClient } from "mongodb";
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
const shelf = "Stationery shelf A";
const isoDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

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
let server;
let origin;

before(async () => {
  client = new MongoClient(readEnvironment().mongoUri, mongoClientOptions);
  await client.connect();

  database = client.db(testDatabaseName);
  collection = database.collection("sessions");
  const checkReady = () => database.command({ ping: 1 });
  await checkReady();

  const model = createSessionsModel(collection);
  await model.ensureIndexes();
  server = createServer(
    createApp({ sessionsService: createSessionsService(model), checkReady }),
  );
  await once(server.listen(0, LOOPBACK_ADDRESS), "listening");
  origin = `http://${LOOPBACK_ADDRESS}:${server.address().port}`;
});

beforeEach(async () => {
  await collection.deleteMany({});
});

after(async () => {
  try {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  } finally {
    try {
      await database?.dropDatabase();
    } finally {
      await client?.close();
    }
  }
});

async function request(path, { method = "GET", body, status = 200 } = {}) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers:
      body === undefined
        ? undefined
        : {
            Origin: origin,
            "Content-Type": "application/json",
          },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  const payload = await response.json();

  assert.equal(
    response.status,
    status,
    `${method} ${path} ${JSON.stringify(payload)}`,
  );
  assert.deepEqual(payload, { data: payload.data });
  return { data: payload.data, headers: response.headers };
}

function saveQuantity(id, sku, phase, revision, quantity) {
  return request(`/api/sessions/${id}/rows/${encodeURIComponent(sku)}`, {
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
