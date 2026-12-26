import { Router } from "express";

import { validateRequest, validateParams } from "@middleware/validation.middleware.js";

import { liveSessionController } from "./live-session.controller.js";

import {
  startLiveSessionParamsSchema,
  getActiveLiveSessionParamsSchema,
  getLiveSessionByIdParamsSchema,
  endLiveSessionParamsSchema,
  endLiveSessionSchema,
} from "./live-session.validation.js";

const router = Router();

// Start live session
router.post(
  "/:presentationId/live/start",
  validateParams(startLiveSessionParamsSchema),
  liveSessionController.startSession.bind(liveSessionController),
);

// Get active live session for a presentation
router.get(
  "/:presentationId/live",
  validateParams(getActiveLiveSessionParamsSchema),
  liveSessionController.getActiveSession.bind(liveSessionController),
);

// Get session by ID
router.get(
  "/live-sessions/:sessionId",
  validateParams(getLiveSessionByIdParamsSchema),
  liveSessionController.getSessionById.bind(liveSessionController),
);

// End live session
router.post(
  "/live-sessions/:sessionId/end",
  validateParams(endLiveSessionParamsSchema),
  validateRequest(endLiveSessionSchema),
  liveSessionController.endSession.bind(liveSessionController),
);

export default router;
