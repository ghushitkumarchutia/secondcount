import { AppError } from "../../common/utils/app-error.js";
import {
  parseCreateSession,
  parseFinishPass,
  parseSaveQuantity,
  parseSessionId,
  parseSku,
} from "./sessions.validation.js";

function requireValid({ value, issues }) {
  if (value === null) {
    throw new AppError(
      400,
      "INVALID_INPUT",
      "Correct the indicated fields and try again.",
      { issues },
    );
  }
  return value;
}

export function createSessionsController(service) {
  return {
    async list(_request, response) {
      response.json({ data: await service.listRecent() });
    },

    async create(request, response) {
      const input = requireValid(parseCreateSession(request.body));
      const { created, view } = await service.create(input);

      if (created) {
        response.location(`/api/sessions/${view.id}`);
      }
      response.status(created ? 201 : 200).json({ data: view });
    },

    async get(request, response) {
      const id = requireValid(parseSessionId(request.params.id));
      response.json({ data: await service.get(id) });
    },

    async saveQuantity(request, response) {
      const id = requireValid(parseSessionId(request.params.id));
      const sku = requireValid(parseSku(request.params.sku));
      const input = requireValid(parseSaveQuantity(request.body));
      response.json({ data: await service.saveQuantity(id, sku, input) });
    },

    async finish(request, response) {
      const id = requireValid(parseSessionId(request.params.id));
      const input = requireValid(parseFinishPass(request.body));
      response.json({ data: await service.finish(id, input) });
    },
  };
}
