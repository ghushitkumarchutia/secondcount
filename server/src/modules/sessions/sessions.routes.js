import { json } from "express";
import {
  methodNotAllowed,
  requireJsonMutation,
} from "../../common/middleware/local-request.js";
import { createSessionsController } from "./sessions.controller.js";

export function registerSessionsRoutes(router, service) {
  const controller = createSessionsController(service);
  const parseJson = json({ limit: 32 * 1024, inflate: false });

  router
    .route("/sessions")
    .get(controller.list)
    .post(requireJsonMutation, parseJson, controller.create)
    .all(methodNotAllowed("GET, HEAD, POST"));

  router
    .route("/sessions/:id")
    .get(controller.get)
    .all(methodNotAllowed("GET, HEAD"));

  router
    .route("/sessions/:id/rows/:sku")
    .patch(requireJsonMutation, parseJson, controller.saveQuantity)
    .all(methodNotAllowed("PATCH"));

  router
    .route("/sessions/:id/finish")
    .post(requireJsonMutation, parseJson, controller.finish)
    .all(methodNotAllowed("POST"));
}
