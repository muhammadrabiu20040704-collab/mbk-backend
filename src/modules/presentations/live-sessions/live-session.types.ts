import type { Types } from "mongoose";

import type { LiveSessionStatus, PresenterConnectionStatus } from "./live-session.enums.js";

export interface ILiveSession {
  presentationId: Types.ObjectId;
  presenterId: Types.ObjectId;
  sessionNumber: number;
  status: LiveSessionStatus;
  presenterConnectionStatus: PresenterConnectionStatus;
  activePresentationId?: Types.ObjectId;
  startedAt: Date;
  endedAt?: Date;
  presenterDisconnectedAt?: Date;
  reconnectDeadlineAt?: Date;
  terminationReason?: string;
  createdAt: Date;
  updatedAt: Date;
}
