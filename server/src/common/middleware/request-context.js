import { randomUUID } from "node:crypto";

export function requestContext(request, response, next) {
  const requestId = randomUUID();
  const startedAt = performance.now();

  response.locals.requestId = requestId;
  response.set({ "X-Request-Id": requestId, "Cache-Control": "no-store" });

  response.once("finish", () => {
    const { statusCode: status } = response;
    const severity = status >= 500 ? "error" : status >= 400 ? "warn" : "info";

    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        severity,
        requestId,
        method: request.method,
        route: request.route ? `/api${request.route.path}` : "unmatched",
        status,
        elapsedMs: Math.round(performance.now() - startedAt),
        errorCode: response.locals.errorCode,
      }),
    );
  });

  next();
}
