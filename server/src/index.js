import { once } from "node:events";
import { createServer } from "node:http";
import { MongoClient } from "mongodb";
import { createApp } from "./app.js";
import {
  LOOPBACK_ADDRESS,
  mongoClientOptions,
  readEnvironment,
} from "./common/config/env.js";
import { createSessionsModel } from "./modules/sessions/sessions.model.js";
import { createSessionsService } from "./modules/sessions/sessions.service.js";

function logProcessEvent(severity, event, details) {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      severity,
      event,
      ...details,
    }),
  );
}

async function stop(server, client) {
  const deadline = setTimeout(() => server.closeAllConnections(), 5000).unref();

  try {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  } finally {
    clearTimeout(deadline);
    await client.close();
  }
}

function installShutdown(server, client) {
  let stopping = false;

  function shutdown() {
    if (stopping) {
      return;
    }
    stopping = true;

    stop(server, client)
      .then(() => logProcessEvent("info", "api_stopped"))
      .catch(() => {
        logProcessEvent("error", "shutdown_failed");
        process.exitCode = 1;
      });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

async function start() {
  let client;
  let failureCategory = "CONFIGURATION_INVALID";

  try {
    const { mongoUri, databaseName, port } = readEnvironment();
    failureCategory = "DATABASE_STARTUP_FAILED";
    client = new MongoClient(mongoUri, mongoClientOptions);
    await client.connect();

    const db = client.db(databaseName);
    const checkReady = () => db.command({ ping: 1 });
    await checkReady();
    const model = createSessionsModel(db.collection("sessions"));
    await model.ensureIndexes();

    failureCategory = "HTTP_STARTUP_FAILED";
    const app = createApp({
      sessionsService: createSessionsService(model),
      checkReady,
      dev: process.argv.includes("--dev"),
    });
    const server = createServer(app);
    await once(server.listen(port, LOOPBACK_ADDRESS), "listening");
    installShutdown(server, client);
    logProcessEvent("info", "api_listening", { host: LOOPBACK_ADDRESS, port });
  } catch {
    logProcessEvent("error", "startup_failed", { category: failureCategory });
    process.exitCode = 1;
    await client?.close();
  }
}

await start();
