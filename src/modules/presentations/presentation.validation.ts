import { z } from "zod";

import {
  PresentationType,
  PresentationVisibility,
  RecordingPreference,
  PresentationStatus,
} from "./presentation.enums.js";

// Shared fields
const presentationFields = {
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(1).max(3000),
  category: z.string().trim().min(1).max(100),
  topic: z.string().trim().min(1).max(200),
  presentationType: z.nativeEnum(PresentationType),
  visibility: z.nativeEnum(PresentationVisibility).optional(),
  recordingPreference: z.nativeEnum(RecordingPreference).optional(),
  scheduledAt: z.string().trim().min(1).optional(),
  durationMinutes: z.coerce.number().int().min(1).max(1440).optional(),
};

// Create
export const createPresentationSchema = z.object(presentationFields).strict();

// Update
export const updatePresentationSchema = z
  .object({
    title: presentationFields.title.optional(),
    description: presentationFields.description.optional(),
    category: presentationFields.category.optional(),
    topic: presentationFields.topic.optional(),
    visibility: presentationFields.visibility,
    recordingPreference: presentationFields.recordingPreference,
    scheduledAt: z.union([z.string().trim().min(1), z.null()]).optional(),
    durationMinutes: presentationFields.durationMinutes,
    status: z.literal(PresentationStatus.CANCELLED).optional(),
  })
  .strict();

// List
export const listPresentationsSchema = z
  .object({
    page: z.coerce.number().int().safe().min(1).default(1),
    limit: z.coerce.number().int().safe().min(1).max(50).default(10),
    type: z.nativeEnum(PresentationType).optional(),
    category: z.string().trim().max(100).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export type CreatePresentationInput = z.infer<typeof createPresentationSchema>;
export type UpdatePresentationRequest = z.infer<typeof updatePresentationSchema>;
export type ListPresentationsQuery = z.infer<typeof listPresentationsSchema>;
