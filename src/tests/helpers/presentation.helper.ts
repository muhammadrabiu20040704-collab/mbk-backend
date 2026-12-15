import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";

import { Presentation } from "../../modules/presentations/presentation.model.js";
import {
  PresentationStatus,
  PresentationType,
  PresentationVisibility,
  RecordingPreference,
} from "../../modules/presentations/presentation.enums.js";

import type { IPresentation } from "../../modules/presentations/presentation.types.js";

type TestPresentationOverrides = Partial<
  Pick<
    IPresentation,
    | "title"
    | "description"
    | "category"
    | "topic"
    | "coverImage"
    | "presentationType"
    | "status"
    | "visibility"
    | "recordingPreference"
    | "scheduledAt"
    | "durationMinutes"
  >
>;

export async function createTestPresentation(
  presenterId: Types.ObjectId,
  overrides: TestPresentationOverrides = {},
) {
  const uniqueId = randomUUID().replaceAll("-", "").slice(0, 12);

  const presentationData: IPresentation = {
    presenterId,

    title: `Test Presentation ${uniqueId}`,
    description: "This is a test presentation for MBK integration testing.",
    category: "Technology",
    topic: "Software Engineering",

    presentationType: PresentationType.RECORDED,
    status: PresentationStatus.PUBLISHED,
    visibility: PresentationVisibility.PUBLIC,
    recordingPreference: RecordingPreference.NONE,

    durationMinutes: 30,

    createdAt: new Date(),
    updatedAt: new Date(),

    ...overrides,
  };

  return Presentation.create(presentationData);
}
