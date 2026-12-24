import express from "express";
import helmet from "helmet";
import { errorHandler } from "./common/middleware/error-handler.js";
import {
  localHostGuard,
  methodNotAllowed,
} from "./common/middleware/local-request.js";
import { requestContext } from "./common/middleware/request-context.js";
import { AppError } from "./common/utils/app-error.js";
import { registerSessionsRoutes } from "./modules/sessions/sessions.routes.js";

export function createApp({ sessionsService, checkReady, dev = false }) {
  const app = express();
  app.enable("case sensitive routing");
  app.disable("x-powered-by");
  app.disable("etag");
  app.disable("trust proxy");

  app.use(
    helmet({
      strictTransportSecurity: false,
      xFrameOptions: { action: "deny" },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
        },
      },
    }),
  );

  const api = express.Router({ caseSensitive: true, strict: true });
  api
    .route("/health")
    .get(async (_request, response) => {
      try {
        await checkReady();
      } catch {
        throw new AppError(
          503,
          "DATABASE_UNAVAILABLE",
          "Check that local MongoDB is running and try again.",
        );
      }
      response.json({ data: { status: "ready" } });
    })
    .all(methodNotAllowed("GET, HEAD"));

  registerSessionsRoutes(api, sessionsService);
  api.use(() => {
    throw new AppError(
      404,
      "ROUTE_NOT_FOUND",
      "This API route could not be found.",
    );
  });

  app.use("/api", requestContext, localHostGuard(dev), api, errorHandler);
  return app;
}
