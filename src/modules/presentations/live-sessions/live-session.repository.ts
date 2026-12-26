import { Schema, model, Types } from "mongoose";
import type { ClientSession } from "mongoose";

import { LiveSession } from "./live-session.model.js";
import type { ILiveSession } from "./live-session.types.js";
import { LiveSessionStatus, PresenterConnectionStatus } from "./live-session.enums.js";

// Session counter interface
interface ILiveSessionCounter {
  presentationId: Types.ObjectId;
  sequence: number;
}

// Session counter schema
const liveSessionCounterSchema = new Schema<ILiveSessionCounter>(
  {
    presentationId: {
      type: Schema.Types.ObjectId,
      ref: "Presentation",
      required: true,
    },

    sequence: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    versionKey: false,
  },
);

liveSessionCounterSchema.index({ presentationId: 1 }, { unique: true });

const LiveSessionCounter = model<ILiveSessionCounter>(
  "LiveSessionCounter",
  liveSessionCounterSchema,
);

export class LiveSessionRepository {
  // Generate next session number atomically
  async getNextSessionNumber(presentationId: Types.ObjectId, session?: ClientSession) {
    const counter = await LiveSessionCounter.findOneAndUpdate(
      { presentationId },
      { $inc: { sequence: 1 } },
      {
        returnDocument: "after",
        session,
      },
    );

    if (!counter) {
      throw new Error("Session counter has not been initialized.");
    }

    return counter.sequence;
  }

  // Initialize counter safely before allocating session numbers
  async initializeSessionCounter(presentationId: Types.ObjectId) {
    const latestSession = await this.findLatestByPresentation(presentationId);

    const initialSequence = latestSession?.sessionNumber ?? 0;

    try {
      await LiveSessionCounter.updateOne(
        { presentationId },
        {
          $max: {
            sequence: initialSequence,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === 11000)) {
        throw error;
      }
    }
  }

  // Create a new live session
  async create(data: Partial<ILiveSession>, session?: ClientSession) {
    const [liveSession] = await LiveSession.create([data], {
      session,
    });

    return liveSession;
  }

  // Find session by ID
  async findById(sessionId: Types.ObjectId) {
    return LiveSession.findById(sessionId);
  }

  // Find active session by presentation
  async findActiveByPresentation(presentationId: Types.ObjectId) {
    return LiveSession.findOne({
      activePresentationId: presentationId,
    });
  }

  // Find latest session belonging to a presentation
  async findLatestByPresentation(presentationId: Types.ObjectId) {
    return LiveSession.findOne({ presentationId }).sort({
      sessionNumber: -1,
    });
  }

  // Find sessions belonging to a presenter
  async findByPresenter(presenterId: Types.ObjectId, page = 1, limit = 10) {
    const skip = (page - 1) * limit;

    const [sessions, total] = await Promise.all([
      LiveSession.find({ presenterId }).sort({ createdAt: -1 }).skip(skip).limit(limit),

      LiveSession.countDocuments({ presenterId }),
    ]);

    return {
      sessions,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Update session by ID
  async updateById(
    sessionId: Types.ObjectId,
    updates: Partial<ILiveSession>,
    unsetFields: string[] = [],
  ) {
    const updateQuery: Record<string, unknown> = {};

    if (Object.keys(updates).length > 0) {
      updateQuery.$set = updates;
    }

    if (unsetFields.length > 0) {
      updateQuery.$unset = Object.fromEntries(unsetFields.map((field) => [field, 1]));
    }

    return LiveSession.findByIdAndUpdate(sessionId, updateQuery, {
      returnDocument: "after",
      runValidators: true,
    });
  }

  // Atomically mark presenter as disconnected
  async markPresenterDisconnected(
    sessionId: Types.ObjectId,
    disconnectedAt: Date,
    reconnectDeadlineAt: Date,
  ) {
    return LiveSession.findOneAndUpdate(
      {
        _id: sessionId,
        status: LiveSessionStatus.LIVE,
        presenterConnectionStatus: PresenterConnectionStatus.CONNECTED,
      },
      {
        $set: {
          presenterConnectionStatus: PresenterConnectionStatus.RECONNECTING,
          presenterDisconnectedAt: disconnectedAt,
          reconnectDeadlineAt,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );
  }

  // Atomically reconnect presenter before deadline
  async markPresenterReconnected(sessionId: Types.ObjectId, currentTime: Date) {
    return LiveSession.findOneAndUpdate(
      {
        _id: sessionId,
        status: LiveSessionStatus.LIVE,
        presenterConnectionStatus: PresenterConnectionStatus.RECONNECTING,
        reconnectDeadlineAt: {
          $gte: currentTime,
        },
      },
      {
        $set: {
          presenterConnectionStatus: PresenterConnectionStatus.CONNECTED,
        },
        $unset: {
          presenterDisconnectedAt: 1,
          reconnectDeadlineAt: 1,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );
  }

  // Complete or cancel session and release active lock
  async endSession(
    sessionId: Types.ObjectId,
    status: LiveSessionStatus.COMPLETED | LiveSessionStatus.CANCELLED,
    endedAt: Date,
    terminationReason?: string,
  ) {
    return LiveSession.findOneAndUpdate(
      {
        _id: sessionId,
        status: {
          $in: [LiveSessionStatus.LIVE, LiveSessionStatus.ENDING],
        },
      },
      {
        $set: {
          status,
          endedAt,
          ...(terminationReason && { terminationReason }),
        },
        $unset: {
          activePresentationId: 1,
          reconnectDeadlineAt: 1,
          presenterDisconnectedAt: 1,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );
  }
}

export const liveSessionRepository = new LiveSessionRepository();
