import { LOOPBACK_ADDRESS } from "../config/env.js";
import { AppError } from "../utils/app-error.js";

export function localHostGuard(dev) {
  return (request, _response, next) => {
    const hosts = request.headersDistinct.host ?? [];
    const [host] = hosts;
    const apiHost = `${LOOPBACK_ADDRESS}:${request.socket.localPort}`;
    const devHost = `${LOOPBACK_ADDRESS}:5173`;

    if (
      hosts.length !== 1 ||
      (host !== apiHost && !(dev && host === devHost))
    ) {
      throw new AppError(
        403,
        "HOST_NOT_ALLOWED",
        "Use the local SecondCount address.",
      );
    }

    next();
  };
}

export function requireJsonMutation(request, _response, next) {
  if (request.get("origin") !== `http://${request.get("host")}`) {
    throw new AppError(
      403,
      "ORIGIN_NOT_ALLOWED",
      "Send changes from the local SecondCount address.",
    );
  }

  const [mediaType] = (request.get("content-type") ?? "").split(";", 1);
  const encoding = request.get("content-encoding") ?? "identity";
  if (
    mediaType.trim().toLowerCase() !== "application/json" ||
    encoding.trim().toLowerCase() !== "identity"
  ) {
    throw new AppError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Send application/json with identity encoding.",
    );
  }

  next();
}

export function methodNotAllowed(allowed) {
  return (_request, response) => {
    response.set("Allow", allowed);
    throw new AppError(
      405,
      "METHOD_NOT_ALLOWED",
      "Use a supported method for this API route.",
    );
  };
}
