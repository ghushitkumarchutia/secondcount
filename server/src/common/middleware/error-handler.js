import { AppError } from "../utils/app-error.js";

function toPublicError(error) {
  if (error instanceof AppError) {
    return error;
  }

  if (error?.type === "entity.too.large") {
    return new AppError(
      413,
      "BODY_TOO_LARGE",
      "Keep the JSON body within 32 KiB.",
    );
  }

  if (
    error?.type === "encoding.unsupported" ||
    error?.type === "charset.unsupported"
  ) {
    return new AppError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Send application/json with identity encoding and UTF-8.",
    );
  }

  if (
    error?.type === "entity.parse.failed" ||
    error?.type === "request.size.invalid" ||
    (error instanceof URIError && error.status === 400)
  ) {
    return new AppError(
      400,
      "INVALID_INPUT",
      "Check the JSON body or URL and try again.",
    );
  }

  return new AppError(
    500,
    "INTERNAL_ERROR",
    "An unexpected error occurred. Reload the session before retrying a change.",
  );
}

export function errorHandler(error, _request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  const { status, code, message, details } = toPublicError(error);
  response.locals.errorCode = code;
  return response.status(status).json({
    error: { code, message, requestId: response.locals.requestId, ...details },
  });
}
