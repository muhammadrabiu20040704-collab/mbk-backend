import type { Request, Response } from "express";
import { Types } from "mongoose";

import { AppError } from "@utils/app-error.js";
import { liveSessionService } from "./live-session.service.js";

function getCurrentUserId(req: Request): Types.ObjectId {
  const userId = req.user?.sub;

  if (!userId || !Types.ObjectId.isValid(userId)) {
    throw new AppError("Authentication required.", 401);
  }

  return new Types.ObjectId(userId);
}

export class LiveSessionController {
  async startSession(req: Request, res: Response) {
    const presenterId = getCurrentUserId(req);
    const presentationId = req.params.presentationId;

    if (typeof presentationId !== "string" || !presentationId) {
      throw new AppError("A valid presentation ID is required.", 400);
    }

    const session = await liveSessionService.startSession(presenterId, presentationId);

    return res.status(201).json({
      success: true,
      message: "Live session started successfully.",
      data: session,
    });
  }

  async getActiveSession(req: Request, res: Response) {
    const viewerId = getCurrentUserId(req);

    const session = await liveSessionService.getActiveSession(
      res.locals.validatedParams.presentationId as string,
      viewerId,
    );

    return res.status(200).json({
      success: true,
      message: "Active live session retrieved successfully.",
      data: session,
    });
  }

  async getSessionById(req: Request, res: Response) {
    const viewerId = getCurrentUserId(req);

    const session = await liveSessionService.getSessionById(
      res.locals.validatedParams.sessionId as string,
      viewerId,
    );

    return res.status(200).json({
      success: true,
      message: "Live session retrieved successfully.",
      data: session,
    });
  }

  async endSession(req: Request, res: Response) {
    const presenterId = getCurrentUserId(req);
    const sessionId = req.params.sessionId;

    if (typeof sessionId !== "string" || !sessionId) {
      throw new AppError("A valid session ID is required.", 400);
    }

    const session = await liveSessionService.endSession(
      presenterId,
      sessionId,
      req.body?.terminationReason,
    );

    return res.status(200).json({
      success: true,
      message: "Live session completed successfully.",
      data: session,
    });
  }
}

export const liveSessionController = new LiveSessionController();
