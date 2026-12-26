import { Router } from "express";
import { validateRequest, validateQuery } from "@middleware/validation.middleware.js";

import {
  createPresentationSchema,
  updatePresentationSchema,
  listPresentationsSchema,
} from "./presentation.validation.js";
import { authMiddleware } from "@middleware/auth.middleware.js";
import { presentationController } from "./presentation.controller.js";
import { presentationCoverUpload } from "../../shared/media/media.upload.js";
import liveSessionRouter from "./live-sessions/live-session.router.js";

const router = Router();

router.use(authMiddleware);
router.use("/", liveSessionRouter);

router.post(
  "/",
  presentationCoverUpload.single("coverImage"),
  validateRequest(createPresentationSchema),
  presentationController.create.bind(presentationController),
);

router.get(
  "/",
  validateQuery(listPresentationsSchema),
  presentationController.list.bind(presentationController),
);

router.get("/my", presentationController.getMyPresentations.bind(presentationController));

router.get("/:presentationId", presentationController.getById.bind(presentationController));

router.patch(
  "/:presentationId",
  presentationCoverUpload.single("coverImage"),
  validateRequest(updatePresentationSchema),
  presentationController.update.bind(presentationController),
);

export default router;
