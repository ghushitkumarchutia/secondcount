import { MongoServerError } from "mongodb";

const recentOrder = { createdAt: -1, _id: -1 };
const recentProjection = { _id: 1, shelf: 1, phase: 1, createdAt: 1 };

export function createSessionsModel(collection) {
  return {
    ensureIndexes() {
      return collection.createIndex(recentOrder);
    },

    listRecent() {
      return collection
        .find({}, { projection: recentProjection })
        .sort(recentOrder)
        .limit(20)
        .toArray();
    },

    findById(id) {
      return collection.findOne({ _id: id });
    },

    async insert(session) {
      try {
        await collection.insertOne(session);
        return true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) {
          return false;
        }
        throw error;
      }
    },

    updateAtRevision(session, change) {
      const filter = {
        _id: session._id,
        phase: session.phase,
        revision: session.revision,
      };
      const fields =
        "index" in change
          ? { [`rows.${change.index}.${change.field}`]: change.quantity }
          : { phase: change.phase, completedAt: change.completedAt };

      return collection.findOneAndUpdate(
        filter,
        { $set: fields, $inc: { revision: 1 } },
        { returnDocument: "after", includeResultMetadata: false },
      );
    },
  };
}
