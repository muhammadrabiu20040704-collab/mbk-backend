import { z } from "zod";

// Start session
export const startLiveSessionParamsSchema = z
  .object({
    presentationId: z.string().regex(/^[0-9a-fA-F]{24}$/, {
      message: "Invalid presentation ID.",
    }),
  })
  .strict();

// Get active session
export const getActiveLiveSessionParamsSchema = z
  .object({
    presentationId: z.string().regex(/^[0-9a-fA-F]{24}$/, {
      message: "Invalid presentation ID.",
    }),
  })
  .strict();

// Get session by ID
export const getLiveSessionByIdParamsSchema = z
  .object({
    sessionId: z.string().regex(/^[0-9a-fA-F]{24}$/, {
      message: "Invalid session ID.",
    }),
  })
  .strict();

// End session
export const endLiveSessionParamsSchema = z
  .object({
    sessionId: z.string().regex(/^[0-9a-fA-F]{24}$/, {
      message: "Invalid session ID.",
    }),
  })
  .strict();

export const endLiveSessionSchema = z
  .object({
    terminationReason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export type EndLiveSessionInput = z.infer<typeof endLiveSessionSchema>;
