import mongoose, { Types } from "mongoose";
import { AppError } from "@utils/app-error.js";
import { presentationRepository } from "../presentation.repository.js";
import { presentationService } from "../presentation.service.js";
import { liveSessionRepository } from "./live-session.repository.js";
import { LiveSessionStatus, PresenterConnectionStatus } from "./live-session.enums.js";
import { LIVE_SESSION_CONFIG } from "./live-session.config.js";

export class LiveSessionService {
  async startSession(presenterId: Types.ObjectId, presentationId: string) {
    if (!Types.ObjectId.isValid(presenterId)) {
      throw new AppError("Invalid presenter ID.", 400);
    }

    if (!Types.ObjectId.isValid(presentationId)) {
      throw new AppError("Invalid presentation ID.", 400);
    }

    const presentationObjectId = new Types.ObjectId(presentationId);

    const presentation = await presentationRepository.findById(presentationObjectId);

    if (!presentation) {
      throw new AppError("Presentation not found.", 404);
    }

    if (!presentation.presenterId.equals(presenterId)) {
      throw new AppError("You are not allowed to start this presentation.", 403);
    }

    if (presentation.presentationType !== "live") {
      throw new AppError("Only live presentations can start a live session.", 400);
    }

    if (presentation.status !== "draft" && presentation.status !== "scheduled") {
      throw new AppError("This presentation is not eligible to start.", 400);
    }

    if (
      presentation.status === "scheduled" &&
      presentation.scheduledAt &&
      new Date(presentation.scheduledAt).getTime() > Date.now()
    ) {
      throw new AppError("This presentation is not scheduled to start yet.", 400);
    }

    const existingSession =
      await liveSessionRepository.findActiveByPresentation(presentationObjectId);

    if (existingSession) {
      throw new AppError("This presentation already has an active session.", 409);
    }

    await liveSessionRepository.initializeSessionCounter(presentationObjectId);

    const mongoSession = await mongoose.startSession();

    try {
      let createdSession;

      await mongoSession.withTransaction(async () => {
        const sessionNumber = await liveSessionRepository.getNextSessionNumber(
          presentationObjectId,
          mongoSession,
        );

        createdSession = await liveSessionRepository.create(
          {
            presentationId: presentationObjectId,
            presenterId,
            sessionNumber,
            status: LiveSessionStatus.LIVE,
            presenterConnectionStatus: PresenterConnectionStatus.CONNECTED,
            activePresentationId: presentationObjectId,
            startedAt: new Date(),
          },
          mongoSession,
        );
      });
      if (!createdSession) {
        throw new AppError("Failed to create live session.", 500);
      }

      return createdSession;
    } catch (error) {
      if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
        throw new AppError("This presentation already has an active session.", 409);
      }

      throw error;
    } finally {
      await mongoSession.endSession();
    }
  }

  async getActiveSession(presentationId: string, viewerId: Types.ObjectId) {
    if (!Types.ObjectId.isValid(presentationId) || !Types.ObjectId.isValid(viewerId)) {
      throw new AppError("Invalid ID.", 400);
    }

    // Verify that the viewer can access this presentation.
    await presentationService.findById(presentationId, viewerId);

    const session = await liveSessionRepository.findActiveByPresentation(
      new Types.ObjectId(presentationId),
    );

    if (!session) {
      throw new AppError("Active session not found.", 404);
    }

    return session;
  }

  async getSessionById(sessionId: string, viewerId: Types.ObjectId) {
    if (!Types.ObjectId.isValid(sessionId) || !Types.ObjectId.isValid(viewerId)) {
      throw new AppError("Invalid ID.", 400);
    }

    const session = await liveSessionRepository.findById(new Types.ObjectId(sessionId));

    if (!session) {
      throw new AppError("Live session not found.", 404);
    }

    // Verify access through the parent presentation.
    await presentationService.findById(session.presentationId.toString(), viewerId);

    return session;
  }

  async endSession(presenterId: Types.ObjectId, sessionId: string, terminationReason?: string) {
    if (!Types.ObjectId.isValid(presenterId)) {
      throw new AppError("Invalid presenter ID.", 400);
    }

    if (!Types.ObjectId.isValid(sessionId)) {
      throw new AppError("Invalid session ID.", 400);
    }

    const sessionObjectId = new Types.ObjectId(sessionId);

    const liveSession = await liveSessionRepository.findById(sessionObjectId);

    if (!liveSession) {
      throw new AppError("Live session not found.", 404);
    }

    if (!liveSession.presenterId.equals(presenterId)) {
      throw new AppError("You are not allowed to end this session.", 403);
    }

    if (
      liveSession.status !== LiveSessionStatus.LIVE &&
      liveSession.status !== LiveSessionStatus.ENDING
    ) {
      throw new AppError("This session is no longer active.", 400);
    }

    const endedSession = await liveSessionRepository.endSession(
      sessionObjectId,
      LiveSessionStatus.COMPLETED,
      new Date(),
      terminationReason,
    );

    if (!endedSession) {
      throw new AppError("Session could not be completed.", 409);
    }

    return endedSession;
  }

  async handlePresenterDisconnect(sessionId: string) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new AppError("Invalid session ID.", 400);
    }

    const sessionObjectId = new Types.ObjectId(sessionId);

    const session = await liveSessionRepository.findById(sessionObjectId);

    if (!session) {
      throw new AppError("Live session not found.", 404);
    }

    if (session.status !== LiveSessionStatus.LIVE) {
      throw new AppError("This session is no longer active.", 409);
    }

    const disconnectedAt = new Date();

    const reconnectDeadlineAt = new Date(
      disconnectedAt.getTime() + LIVE_SESSION_CONFIG.PRESENTER_GRACE_PERIOD_SECONDS * 1000,
    );

    const updatedSession = await liveSessionRepository.markPresenterDisconnected(
      sessionObjectId,
      disconnectedAt,
      reconnectDeadlineAt,
    );

    if (updatedSession) {
      return updatedSession;
    }

    // Handle duplicate disconnect events safely.
    const currentSession = await liveSessionRepository.findById(sessionObjectId);

    if (
      currentSession?.status === LiveSessionStatus.LIVE &&
      currentSession.presenterConnectionStatus === PresenterConnectionStatus.RECONNECTING
    ) {
      return currentSession;
    }

    throw new AppError("Presenter disconnect could not be processed.", 409);
  }

  async handlePresenterReconnect(sessionId: string) {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new AppError("Invalid session ID.", 400);
    }

    const sessionObjectId = new Types.ObjectId(sessionId);

    const session = await liveSessionRepository.findById(sessionObjectId);

    if (!session) {
      throw new AppError("Live session not found.", 404);
    }

    if (session.status !== LiveSessionStatus.LIVE) {
      throw new AppError("This session is no longer active.", 409);
    }

    const reconnectedSession = await liveSessionRepository.markPresenterReconnected(
      sessionObjectId,
      new Date(),
    );

    if (!reconnectedSession) {
      throw new AppError(
        "Presenter reconnection grace period has expired or session is no longer reconnecting.",
        409,
      );
    }

    return reconnectedSession;
  }
}
export const liveSessionService = new LiveSessionService();
