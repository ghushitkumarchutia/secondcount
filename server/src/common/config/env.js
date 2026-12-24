export const LOOPBACK_ADDRESS = "127.0.0.1";

export const mongoClientOptions = {
  maxPoolSize: 10,
  connectTimeoutMS: 2500,
  serverSelectionTimeoutMS: 2500,
  waitQueueTimeoutMS: 2000,
  socketTimeoutMS: 5000,
  directConnection: true,
  retryReads: false,
  retryWrites: false,
  writeConcern: { w: 1, journal: true },
};

function isValidPort(port) {
  return (
    typeof port === "string" &&
    /^\d{1,5}$/u.test(port) &&
    Number(port) >= 1 &&
    Number(port) <= 65535
  );
}

export function readEnvironment(environment = process.env) {
  const {
    MONGODB_URI: mongoUri,
    MONGODB_DB: databaseName,
    PORT = "3000",
  } = environment;
  const mongoAddress = /^mongodb:\/\/127\.0\.0\.1:(\d{1,5})$/u.exec(mongoUri);

  if (!mongoAddress || !isValidPort(mongoAddress[1])) {
    throw new Error(
      "MONGODB_URI must specify a single IPv4 loopback MongoDB address and port.",
    );
  }

  if (
    typeof databaseName !== "string" ||
    !/^[a-z][a-z0-9_]{0,47}$/u.test(databaseName)
  ) {
    throw new Error(
      "MONGODB_DB must be a lowercase database name of 1–48 characters starting with a letter.",
    );
  }

  if (!isValidPort(PORT)) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return { mongoUri, databaseName, port: Number(PORT) };
}
