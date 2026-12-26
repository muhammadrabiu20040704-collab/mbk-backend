import { Schema, model } from "mongoose";

import type { ILiveSession } from "./live-session.types.js";

import { LiveSessionStatus, PresenterConnectionStatus } from "./live-session.enums.js";

const liveSessionSchema = new Schema<ILiveSession>(
  {
    presentationId: {
      type: Schema.Types.ObjectId,
      ref: "Presentation",
      required: true,
    },

    presenterId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    sessionNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "Session number must be an integer.",
      },
    },

    status: {
      type: String,
      enum: Object.values(LiveSessionStatus),
      required: true,
    },

    presenterConnectionStatus: {
      type: String,
      enum: Object.values(PresenterConnectionStatus),
      required: true,
      default: PresenterConnectionStatus.CONNECTED,
    },

    activePresentationId: {
      type: Schema.Types.ObjectId,
      ref: "Presentation",
      default: undefined,
    },

    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },

    endedAt: {
      type: Date,
      default: undefined,
    },

    presenterDisconnectedAt: {
      type: Date,
      default: undefined,
    },

    reconnectDeadlineAt: {
      type: Date,
      default: undefined,
    },

    terminationReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: undefined,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Unique session number within each presentation
liveSessionSchema.index(
  {
    presentationId: 1,
    sessionNumber: 1,
  },
  {
    unique: true,
  },
);

// Only one active session per presentation
liveSessionSchema.index(
  {
    activePresentationId: 1,
  },
  {
    unique: true,
    sparse: true,
  },
);

// Presenter session history
liveSessionSchema.index({
  presenterId: 1,
  createdAt: -1,
});

// Presentation session history
liveSessionSchema.index({
  presentationId: 1,
  sessionNumber: -1,
});

export const LiveSession = model<ILiveSession>("LiveSession", liveSessionSchema);
