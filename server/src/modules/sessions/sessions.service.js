import { AppError } from "../../common/utils/app-error.js";
import {
  planFinish,
  planObservation,
  SESSION_PHASE,
} from "./sessions.domain.js";
import { toSessionSummary, toSessionView } from "./sessions.view.js";

const domainErrors = {
  SESSION_COMPLETE: [
    409,
    "This session is complete and its counts are locked.",
  ],
  SKU_NOT_FOUND: [404, "This SKU is missing from the session."],
  SKU_NOT_IN_RECOUNT: [
    409,
    "Only first-pass mismatches are eligible for recount.",
  ],
  PASS_INCOMPLETE: [
    409,
    "Save all required counts before finishing this pass.",
  ],
};

function domainError(code, details) {
  const [status, message] = domainErrors[code];
  return new AppError(status, code, message, details);
}

function staleSessionError() {
  return new AppError(
    409,
    "STALE_SESSION",
    "Reload the latest session before applying this change.",
  );
}

function hasSameBaseline(session, input) {
  return (
    session.shelf === input.shelf &&
    session.rows.length === input.rows.length &&
    input.rows.every(({ sku, expected }, index) => {
      const original = session.rows[index];
      return original.sku === sku && original.expected === expected;
    })
  );
}

export function createSessionsService(model) {
  async function requireSession(id) {
    const session = await model.findById(id);
    if (!session) {
      throw new AppError(
        404,
        "SESSION_NOT_FOUND",
        "This session could not be found.",
      );
    }
    return session;
  }

  async function requireCurrentPass(id, { phase, revision }) {
    const session = await requireSession(id);
    if (session.phase === SESSION_PHASE.COMPLETE) {
      throw domainError("SESSION_COMPLETE");
    }
    if (session.phase !== phase || session.revision !== revision) {
      throw staleSessionError();
    }
    return session;
  }

  async function applyChange(session, change) {
    if (!Number.isSafeInteger(session.revision + 1)) {
      throw new RangeError("Session revision cannot be incremented safely.");
    }

    const updated = await model.updateAtRevision(session, change);
    if (!updated) {
      throw staleSessionError();
    }
    return toSessionView(updated);
  }

  return {
    async listRecent() {
      return (await model.listRecent()).map(toSessionSummary);
    },

    async get(id) {
      return toSessionView(await requireSession(id));
    },

    async create(input) {
      const session = {
        _id: input.id,
        shelf: input.shelf,
        phase: SESSION_PHASE.FIRST_COUNT,
        revision: 0,
        createdAt: new Date(),
        completedAt: null,
        rows: input.rows.map(({ sku, expected }) => ({
          sku,
          expected,
          firstCount: null,
          recount: null,
        })),
      };

      if (await model.insert(session)) {
        return { created: true, view: toSessionView(session) };
      }

      const existing = await requireSession(input.id);
      if (!hasSameBaseline(existing, input)) {
        throw new AppError(
          409,
          "CREATE_ID_REUSED",
          "This session ID already belongs to a different sheet.",
        );
      }

      return { created: false, view: toSessionView(existing) };
    },

    async saveQuantity(id, sku, input) {
      const session = await requireCurrentPass(id, input);
      const observation = planObservation(session, sku, input.quantity);
      if (observation.code) {
        throw domainError(observation.code);
      }
      return applyChange(session, observation);
    },

    async finish(id, input) {
      const session = await requireCurrentPass(id, input);
      const transition = planFinish(session);
      if (transition.code) {
        throw domainError(transition.code, {
          missingSkus: transition.missingSkus,
        });
      }

      const { phase } = transition;
      return applyChange(session, {
        phase,
        completedAt: phase === SESSION_PHASE.COMPLETE ? new Date() : null,
      });
    },
  };
}
