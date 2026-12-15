import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import request from "supertest";

import app, { API_PREFIX } from "../../../app.js";

import { createTestUser } from "../../../tests/helpers/user.helper.js";
import { createTestAuth } from "../../../tests/helpers/auth.helper.js";
import { createTestConnection } from "../../../tests/helpers/connection.helper.js";
import { createTestPresentation } from "../../../tests/helpers/presentation.helper.js";

import { User } from "../../users/user.model.js";
import { Presentation } from "../presentation.model.js";
import { Connection } from "../../network/connections/connection.model.js";

import {
  PresentationStatus,
  PresentationType,
  PresentationVisibility,
} from "../presentation.enums.js";

import { ConnectionStatus } from "../../network/connections/connection.enums.js";

import type { IUser } from "../../users/user.types.js";

describe("Presentation Integration Tests", () => {
  let owner: IUser;
  let acceptedViewer: IUser;
  let pendingViewer: IUser;
  let outsider: IUser;

  let ownerAuth: string;
  let acceptedAuth: string;
  let pendingAuth: string;
  let outsiderAuth: string;
  let ownsDatabaseConnection = false;

  beforeAll(async () => {
    const mongoUri = process.env.MONGODB_TEST_URI;

    if (!mongoUri) {
      throw new Error("MONGODB_TEST_URI is required for integration tests");
    }

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
      ownsDatabaseConnection = true;
    }

    owner = await createTestUser();
    acceptedViewer = await createTestUser();
    pendingViewer = await createTestUser();
    outsider = await createTestUser();

    ownerAuth = createTestAuth(owner).authorization;
    acceptedAuth = createTestAuth(acceptedViewer).authorization;
    pendingAuth = createTestAuth(pendingViewer).authorization;
    outsiderAuth = createTestAuth(outsider).authorization;

    await createTestConnection(owner._id, acceptedViewer._id, ConnectionStatus.ACCEPTED);

    await createTestConnection(owner._id, pendingViewer._id, ConnectionStatus.PENDING);
  });

  afterAll(async () => {
    try {
      const userIds = [owner?._id, acceptedViewer?._id, pendingViewer?._id, outsider?._id].filter(
        Boolean,
      );

      if (userIds.length > 0) {
        await Presentation.deleteMany({
          presenterId: { $in: userIds },
        });

        await Connection.deleteMany({
          $or: [{ requesterId: { $in: userIds } }, { recipientId: { $in: userIds } }],
        });

        await User.deleteMany({
          _id: { $in: userIds },
        });
      }
    } finally {
      if (ownsDatabaseConnection && mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }
  });

  describe("Authentication", () => {
    it("should reject requests without authentication", async () => {
      const response = await request(app).get(`${API_PREFIX}/presentations/my`);

      expect(response.status).toBe(401);
    });
  });

  describe("POST /presentations", () => {
    it("should create a recorded presentation successfully", async () => {
      const response = await request(app)
        .post(`${API_PREFIX}/presentations`)
        .set("Authorization", ownerAuth)
        .send({
          title: "Integration Test Presentation",
          description: "Testing MBK presentation creation.",
          category: "Technology",
          topic: "Software Engineering",
          presentationType: PresentationType.RECORDED,
          durationMinutes: 30,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);

      expect(response.body.data).toMatchObject({
        presenterId: owner._id.toString(),
        title: "Integration Test Presentation",
        presentationType: PresentationType.RECORDED,
        status: PresentationStatus.PUBLISHED,
        durationMinutes: 30,
      });
    });
  });

  describe("GET /presentations/my", () => {
    it("should retrieve only the authenticated user's presentations", async () => {
      const response = await request(app)
        .get(`${API_PREFIX}/presentations/my`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);

      expect(
        response.body.data.every(
          (presentation: { presenterId: string }) =>
            presentation.presenterId === owner._id.toString(),
        ),
      ).toBe(true);
    });
  });

  describe("Presentation Visibility Access Control", () => {
    it("should allow any authenticated user to view PUBLIC presentations", async () => {
      const presentation = await createTestPresentation(owner._id, {
        visibility: PresentationVisibility.PUBLIC,
      });

      const response = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(200);
    });

    it("should allow only the owner to view PRIVATE presentations", async () => {
      const presentation = await createTestPresentation(owner._id, {
        visibility: PresentationVisibility.PRIVATE,
      });

      const ownerResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", ownerAuth);

      const outsiderResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", outsiderAuth);

      expect(ownerResponse.status).toBe(200);
      expect(outsiderResponse.status).toBe(404);
    });

    it("should allow accepted connections to view CONNECTIONS presentations", async () => {
      const presentation = await createTestPresentation(owner._id, {
        visibility: PresentationVisibility.CONNECTIONS,
      });

      const acceptedResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", acceptedAuth);

      const pendingResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", pendingAuth);

      const outsiderResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", outsiderAuth);

      expect(acceptedResponse.status).toBe(200);
      expect(pendingResponse.status).toBe(404);
      expect(outsiderResponse.status).toBe(404);
    });

    it("should allow only the owner to view DRAFT presentations", async () => {
      const presentation = await createTestPresentation(owner._id, {
        status: PresentationStatus.DRAFT,
        presentationType: PresentationType.LIVE,
        visibility: PresentationVisibility.PUBLIC,
      });

      const ownerResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", ownerAuth);

      const outsiderResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", outsiderAuth);

      expect(ownerResponse.status).toBe(200);
      expect(outsiderResponse.status).toBe(404);
    });

    it("should allow only the owner to view CANCELLED presentations", async () => {
      const presentation = await createTestPresentation(owner._id, {
        status: PresentationStatus.CANCELLED,
        presentationType: PresentationType.LIVE,
        visibility: PresentationVisibility.PUBLIC,
      });

      const ownerResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", ownerAuth);

      const outsiderResponse = await request(app)
        .get(`${API_PREFIX}/presentations/${presentation._id}`)
        .set("Authorization", outsiderAuth);

      expect(ownerResponse.status).toBe(200);
      expect(outsiderResponse.status).toBe(404);
    });
  });

  describe("GET /presentations - Public Feed", () => {
    it("should return eligible public and accepted-connection presentations only", async () => {
      const [
        publicPresentation,
        connectionsPresentation,
        privatePresentation,
        draftPresentation,
        cancelledPresentation,
        futureLivePresentation,
        expiredLivePresentation,
      ] = await Promise.all([
        createTestPresentation(owner._id, {
          title: "Feed Public Presentation",
          visibility: PresentationVisibility.PUBLIC,
        }),

        createTestPresentation(owner._id, {
          title: "Feed Connections Presentation",
          visibility: PresentationVisibility.CONNECTIONS,
        }),

        createTestPresentation(owner._id, {
          title: "Feed Private Presentation",
          visibility: PresentationVisibility.PRIVATE,
        }),

        createTestPresentation(owner._id, {
          title: "Feed Draft Presentation",
          presentationType: PresentationType.LIVE,
          status: PresentationStatus.DRAFT,
          visibility: PresentationVisibility.PUBLIC,
        }),

        createTestPresentation(owner._id, {
          title: "Feed Cancelled Presentation",
          presentationType: PresentationType.LIVE,
          status: PresentationStatus.CANCELLED,
          visibility: PresentationVisibility.PUBLIC,
        }),

        createTestPresentation(owner._id, {
          title: "Feed Future Live Presentation",
          presentationType: PresentationType.LIVE,
          status: PresentationStatus.SCHEDULED,
          visibility: PresentationVisibility.PUBLIC,
          scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        }),

        createTestPresentation(owner._id, {
          title: "Feed Expired Live Presentation",
          presentationType: PresentationType.LIVE,
          status: PresentationStatus.SCHEDULED,
          visibility: PresentationVisibility.PUBLIC,
          scheduledAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        }),
      ]);

      const response = await request(app)
        .get(`${API_PREFIX}/presentations`)
        .set("Authorization", acceptedAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      const presentations = response.body.data.presentations as {
        _id: string;
        title: string;
      }[];

      const returnedIds = presentations.map((item) => item._id);

      // Eligible presentations must appear.
      expect(returnedIds).toContain(publicPresentation._id.toString());
      expect(returnedIds).toContain(connectionsPresentation._id.toString());
      expect(returnedIds).toContain(futureLivePresentation._id.toString());

      // Ineligible presentations must not appear.
      expect(returnedIds).not.toContain(privatePresentation._id.toString());
      expect(returnedIds).not.toContain(draftPresentation._id.toString());
      expect(returnedIds).not.toContain(cancelledPresentation._id.toString());
      expect(returnedIds).not.toContain(expiredLivePresentation._id.toString());
    }, 90000);
  });

  describe("Presentation Request Validation", () => {
    describe("POST /presentations", () => {
      it("should reject a title shorter than 3 characters", async () => {
        const response = await request(app)
          .post(`${API_PREFIX}/presentations`)
          .set("Authorization", ownerAuth)
          .send({
            title: "AB",
            description: "Testing invalid presentation title.",
            category: "Technology",
            topic: "Backend Engineering",
            presentationType: PresentationType.RECORDED,
          });

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
        expect(response.body.message).toBe("Validation failed");
        expect(response.body.errors.title).toBeDefined();
      });

      it("should reject unknown fields such as presenterId", async () => {
        const response = await request(app)
          .post(`${API_PREFIX}/presentations`)
          .set("Authorization", ownerAuth)
          .send({
            title: "Valid Presentation",
            description: "Testing unknown request fields.",
            category: "Technology",
            topic: "Backend Engineering",
            presentationType: PresentationType.RECORDED,
            presenterId: outsider._id.toString(),
          });

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
      });
    });

    describe("PATCH /presentations/:presentationId", () => {
      it("should reject unsupported presentation status changes", async () => {
        const presentation = await createTestPresentation(owner._id);

        const response = await request(app)
          .patch(`${API_PREFIX}/presentations/${presentation._id}`)
          .set("Authorization", ownerAuth)
          .send({
            status: PresentationStatus.PUBLISHED,
          });

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
        expect(response.body.errors.status).toBeDefined();
      });
    });

    describe("GET /presentations", () => {
      it("should reject a limit greater than 50", async () => {
        const response = await request(app)
          .get(`${API_PREFIX}/presentations?limit=100`)
          .set("Authorization", ownerAuth);

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
      });

      it("should reject an invalid presentation type", async () => {
        const response = await request(app)
          .get(`${API_PREFIX}/presentations?type=invalid`)
          .set("Authorization", ownerAuth);

        expect(response.status).toBe(400);
        expect(response.body.success).toBe(false);
      });
    });
  });
});
