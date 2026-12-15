import { describe, it, expect } from "vitest";

import {
  createPresentationSchema,
  updatePresentationSchema,
  listPresentationsSchema,
} from "../presentation.validation.js";

import { PresentationType, PresentationStatus } from "../presentation.enums.js";

describe("Presentation Validation", () => {
  describe("Create Schema", () => {
    const validData = {
      title: "MBK Engineering",
      description: "A software engineering presentation.",
      category: "Technology",
      topic: "Backend Engineering",
      presentationType: PresentationType.RECORDED,
    };

    it("should accept valid presentation data", () => {
      const result = createPresentationSchema.safeParse(validData);

      expect(result.success).toBe(true);
    });

    it("should reject a title shorter than 3 characters", () => {
      const result = createPresentationSchema.safeParse({
        ...validData,
        title: "AB",
      });

      expect(result.success).toBe(false);
    });

    it("should reject an invalid presentation type", () => {
      const result = createPresentationSchema.safeParse({
        ...validData,
        presentationType: "invalid",
      });

      expect(result.success).toBe(false);
    });

    it("should reject unknown fields", () => {
      const result = createPresentationSchema.safeParse({
        ...validData,
        presenterId: "507f1f77bcf86cd799439011",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("Update Schema", () => {
    it("should accept cancellation", () => {
      const result = updatePresentationSchema.safeParse({
        status: PresentationStatus.CANCELLED,
      });

      expect(result.success).toBe(true);
    });

    it("should reject unsupported status changes", () => {
      const result = updatePresentationSchema.safeParse({
        status: PresentationStatus.PUBLISHED,
      });

      expect(result.success).toBe(false);
    });

    it("should accept scheduledAt null", () => {
      const result = updatePresentationSchema.safeParse({
        scheduledAt: null,
      });

      expect(result.success).toBe(true);
    });

    it("should reject unknown fields", () => {
      const result = updatePresentationSchema.safeParse({
        presenterId: "507f1f77bcf86cd799439011",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("List Schema", () => {
    it("should apply default pagination", () => {
      const result = listPresentationsSchema.safeParse({});

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.data.page).toBe(1);
        expect(result.data.limit).toBe(10);
      }
    });

    it("should coerce valid pagination strings", () => {
      const result = listPresentationsSchema.safeParse({
        page: "2",
        limit: "20",
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.data.page).toBe(2);
        expect(result.data.limit).toBe(20);
      }
    });

    it("should reject a limit above 50", () => {
      const result = listPresentationsSchema.safeParse({
        limit: "100",
      });

      expect(result.success).toBe(false);
    });
  });
});
