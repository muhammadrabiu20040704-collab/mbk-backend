import mongoose, { Types } from "mongoose";
import type { ClientSession } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LiveSession } from "../live-session.model.js";
import { liveSessionRepository } from "../live-session.repository.js";
import { LiveSessionStatus, PresenterConnectionStatus } from "../live-session.enums.js";

// The counter model is registered when the repository module is imported.
const LiveSessionCounter = mongoose.model("LiveSessionCounter");

describe("LiveSessionRepository Integration Tests", () => {
  let ownsDatabaseConnection = false;

  const testPresentationIds: Types.ObjectId[] = [];

  const presenterId = new Types.ObjectId();

  const createPresentationId = () => {
    const id = new Types.ObjectId();
    testPresentationIds.push(id);
    return id;
  };

  const createSession = async (
    presentationId: Types.ObjectId,
    options: {
      sessionNumber?: number;
      status?: LiveSessionStatus;
      active?: boolean;
    } = {},
  ) => {
    return liveSessionRepository.create({
      presentationId,
      presenterId,
      sessionNumber: options.sessionNumber ?? 1,
      status: options.status ?? LiveSessionStatus.LIVE,
      presenterConnectionStatus: PresenterConnectionStatus.CONNECTED,
      ...(options.active ? { activePresentationId: presentationId } : {}),
    });
  };

  beforeAll(async () => {
    const testUri = process.env.MONGODB_TEST_URI;

    if (!testUri) {
      throw new Error("MONGODB_TEST_URI is required for testing.");
    }

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testUri);
      ownsDatabaseConnection = true;
    }

    if (mongoose.connection.db?.databaseName !== "mbk_test") {
      throw new Error("Safety check failed: tests must run against mbk_test.");
    }

    await LiveSession.init();
    await LiveSessionCounter.init();
  });

  afterAll(async () => {
    try {
      if (testPresentationIds.length > 0) {
        await Promise.all([
          LiveSession.deleteMany({
            presentationId: { $in: testPresentationIds },
          }),
          LiveSessionCounter.deleteMany({
            presentationId: { $in: testPresentationIds },
          }),
        ]);
      }
    } finally {
      if (ownsDatabaseConnection) {
        await mongoose.disconnect();
      }
    }
  });

  describe("create()", () => {
    it("should create a live session successfully", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        active: true,
      });

      expect(session._id).toBeDefined();
      expect(session.presentationId.toString()).toBe(presentationId.toString());
      expect(session.presenterId.toString()).toBe(presenterId.toString());
      expect(session.sessionNumber).toBe(1);
      expect(session.status).toBe(LiveSessionStatus.LIVE);
      expect(session.presenterConnectionStatus).toBe(PresenterConnectionStatus.CONNECTED);
    });

    it("should reject duplicate session numbers for one presentation", async () => {
      const presentationId = createPresentationId();

      await createSession(presentationId);

      await expect(createSession(presentationId)).rejects.toMatchObject({
        code: 11000,
      });
    });

    it("should reject two active sessions for one presentation", async () => {
      const presentationId = createPresentationId();

      await createSession(presentationId, {
        active: true,
      });

      await expect(
        liveSessionRepository.create({
          presentationId,
          presenterId,
          sessionNumber: 2,
          status: LiveSessionStatus.LIVE,
          activePresentationId: presentationId,
        }),
      ).rejects.toMatchObject({
        code: 11000,
      });
    });
  });

  describe("findById()", () => {
    it("should find an existing session", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const result = await liveSessionRepository.findById(session._id);

      expect(result).not.toBeNull();
      expect(result?._id.toString()).toBe(session._id.toString());
    });

    it("should return null for a nonexistent session", async () => {
      const result = await liveSessionRepository.findById(new Types.ObjectId());

      expect(result).toBeNull();
    });
  });

  describe("findActiveByPresentation()", () => {
    it("should return the active session", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        active: true,
      });

      const result = await liveSessionRepository.findActiveByPresentation(presentationId);

      expect(result?._id.toString()).toBe(session._id.toString());
    });

    it("should return null when no active session exists", async () => {
      const presentationId = createPresentationId();

      const result = await liveSessionRepository.findActiveByPresentation(presentationId);

      expect(result).toBeNull();
    });
  });

  describe("findLatestByPresentation()", () => {
    it("should return the session with the highest session number", async () => {
      const presentationId = createPresentationId();

      await createSession(presentationId, {
        sessionNumber: 1,
        status: LiveSessionStatus.COMPLETED,
      });

      const latestSession = await createSession(presentationId, {
        sessionNumber: 2,
        status: LiveSessionStatus.COMPLETED,
      });

      const result = await liveSessionRepository.findLatestByPresentation(presentationId);

      expect(result?.sessionNumber).toBe(2);
      expect(result?._id.toString()).toBe(latestSession._id.toString());
    });
  });

  describe("initializeSessionCounter()", () => {
    it("should initialize the counter from the latest session number", async () => {
      const presentationId = createPresentationId();

      await createSession(presentationId, {
        sessionNumber: 4,
        status: LiveSessionStatus.COMPLETED,
      });

      await liveSessionRepository.initializeSessionCounter(presentationId);

      const nextNumber = await liveSessionRepository.getNextSessionNumber(presentationId);

      expect(nextNumber).toBe(5);
    });

    it("should initialize a new counter at zero", async () => {
      const presentationId = createPresentationId();

      await liveSessionRepository.initializeSessionCounter(presentationId);

      const nextNumber = await liveSessionRepository.getNextSessionNumber(presentationId);

      expect(nextNumber).toBe(1);
    });
  });

  describe("getNextSessionNumber()", () => {
    it("should increment the counter sequentially", async () => {
      const presentationId = createPresentationId();

      await liveSessionRepository.initializeSessionCounter(presentationId);

      const first = await liveSessionRepository.getNextSessionNumber(presentationId);

      const second = await liveSessionRepository.getNextSessionNumber(presentationId);

      expect(first).toBe(1);
      expect(second).toBe(2);
    });

    it("should generate unique numbers during concurrent requests", async () => {
      const presentationId = createPresentationId();

      await liveSessionRepository.initializeSessionCounter(presentationId);

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          liveSessionRepository.getNextSessionNumber(presentationId),
        ),
      );

      expect(new Set(results).size).toBe(10);

      expect([...results].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });

    it("should reject when the counter has not been initialized", async () => {
      const presentationId = createPresentationId();

      await expect(liveSessionRepository.getNextSessionNumber(presentationId)).rejects.toThrow(
        "Session counter has not been initialized.",
      );
    });

    it("should rollback counter increment when a transaction fails", async () => {
      const presentationId = createPresentationId();

      await liveSessionRepository.initializeSessionCounter(presentationId);

      const transaction: ClientSession = await mongoose.startSession();

      try {
        await expect(
          transaction.withTransaction(async () => {
            await liveSessionRepository.getNextSessionNumber(presentationId, transaction);

            throw new Error("Simulated transaction failure.");
          }),
        ).rejects.toThrow("Simulated transaction failure.");
      } finally {
        await transaction.endSession();
      }

      const nextNumber = await liveSessionRepository.getNextSessionNumber(presentationId);

      expect(nextNumber).toBe(1);
    });
  });

  describe("findByPresenter()", () => {
    it("should return presenter sessions with pagination metadata", async () => {
      const presentationIds = [
        createPresentationId(),
        createPresentationId(),
        createPresentationId(),
      ];

      for (const presentationId of presentationIds) {
        await createSession(presentationId, {
          status: LiveSessionStatus.COMPLETED,
        });
      }

      const result = await liveSessionRepository.findByPresenter(presenterId, 1, 2);

      expect(result.sessions).toHaveLength(2);
      expect(result.total).toBeGreaterThanOrEqual(3);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(2);
      expect(result.totalPages).toBeGreaterThanOrEqual(2);
    });

    it("should return an empty array when the requested page has no records", async () => {
      const result = await liveSessionRepository.findByPresenter(new Types.ObjectId(), 1, 10);

      expect(result.sessions).toHaveLength(0);
      expect(result.total).toBe(0);
      expect(result.totalPages).toBe(0);
    });
  });

  describe("updateById()", () => {
    it("should update session fields", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const result = await liveSessionRepository.updateById(session._id, {
        terminationReason: "Test update",
      });

      expect(result?.terminationReason).toBe("Test update");
    });

    it("should unset specified fields", async () => {
      const presentationId = createPresentationId();

      const session = await liveSessionRepository.create({
        presentationId,
        presenterId,
        sessionNumber: 1,
        status: LiveSessionStatus.LIVE,
        activePresentationId: presentationId,
        reconnectDeadlineAt: new Date(Date.now() + 60_000),
      });

      const result = await liveSessionRepository.updateById(session._id, {}, [
        "reconnectDeadlineAt",
      ]);

      expect(result?.reconnectDeadlineAt).toBeUndefined();
    });

    it("should return null for a nonexistent session", async () => {
      const result = await liveSessionRepository.updateById(new Types.ObjectId(), {
        terminationReason: "Not found",
      });

      expect(result).toBeNull();
    });
  });

  describe("markPresenterDisconnected()", () => {
    it("should mark a connected presenter as reconnecting", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const disconnectedAt = new Date();
      const reconnectDeadlineAt = new Date(disconnectedAt.getTime() + 60_000);

      const result = await liveSessionRepository.markPresenterDisconnected(
        session._id,
        disconnectedAt,
        reconnectDeadlineAt,
      );

      expect(result?.presenterConnectionStatus).toBe(PresenterConnectionStatus.RECONNECTING);

      expect(result?.presenterDisconnectedAt?.getTime()).toBe(disconnectedAt.getTime());

      expect(result?.reconnectDeadlineAt?.getTime()).toBe(reconnectDeadlineAt.getTime());
    });

    it("should allow only one concurrent disconnect transition", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const disconnectedAt = new Date();
      const deadline = new Date(disconnectedAt.getTime() + 60_000);

      const results = await Promise.all([
        liveSessionRepository.markPresenterDisconnected(session._id, disconnectedAt, deadline),
        liveSessionRepository.markPresenterDisconnected(session._id, disconnectedAt, deadline),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it("should not disconnect a completed session", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        status: LiveSessionStatus.COMPLETED,
      });

      const result = await liveSessionRepository.markPresenterDisconnected(
        session._id,
        new Date(),
        new Date(Date.now() + 60_000),
      );

      expect(result).toBeNull();
    });
  });

  describe("markPresenterReconnected()", () => {
    it("should reconnect before the deadline", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const disconnectedAt = new Date();
      const deadline = new Date(disconnectedAt.getTime() + 60_000);

      await liveSessionRepository.markPresenterDisconnected(session._id, disconnectedAt, deadline);

      const result = await liveSessionRepository.markPresenterReconnected(
        session._id,
        new Date(deadline.getTime() - 1),
      );

      expect(result?.presenterConnectionStatus).toBe(PresenterConnectionStatus.CONNECTED);

      expect(result?.presenterDisconnectedAt).toBeUndefined();
      expect(result?.reconnectDeadlineAt).toBeUndefined();
    });

    it("should allow reconnection exactly at the deadline", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const deadline = new Date(Date.now() + 60_000);

      await liveSessionRepository.markPresenterDisconnected(session._id, new Date(), deadline);

      const result = await liveSessionRepository.markPresenterReconnected(session._id, deadline);

      expect(result?.presenterConnectionStatus).toBe(PresenterConnectionStatus.CONNECTED);
    });

    it("should reject reconnection after the deadline", async () => {
      const presentationId = createPresentationId();
      const session = await createSession(presentationId);

      const deadline = new Date(Date.now() + 60_000);

      await liveSessionRepository.markPresenterDisconnected(session._id, new Date(), deadline);

      const result = await liveSessionRepository.markPresenterReconnected(
        session._id,
        new Date(deadline.getTime() + 1),
      );

      expect(result).toBeNull();
    });
  });

  describe("endSession()", () => {
    it("should complete a live session", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        active: true,
      });

      const endedAt = new Date();

      const result = await liveSessionRepository.endSession(
        session._id,
        LiveSessionStatus.COMPLETED,
        endedAt,
      );

      expect(result?.status).toBe(LiveSessionStatus.COMPLETED);

      expect(result?.endedAt?.getTime()).toBe(endedAt.getTime());

      expect(result?.activePresentationId).toBeUndefined();

      const activeSession = await liveSessionRepository.findActiveByPresentation(presentationId);

      expect(activeSession).toBeNull();
    });

    it("should cancel a live session with a termination reason", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        active: true,
      });

      const result = await liveSessionRepository.endSession(
        session._id,
        LiveSessionStatus.CANCELLED,
        new Date(),
        "Test cancellation",
      );

      expect(result?.status).toBe(LiveSessionStatus.CANCELLED);

      expect(result?.terminationReason).toBe("Test cancellation");
    });

    it("should end a session in ENDING status", async () => {
      const presentationId = createPresentationId();

      const session = await liveSessionRepository.create({
        presentationId,
        presenterId,
        sessionNumber: 1,
        status: LiveSessionStatus.ENDING,
        activePresentationId: presentationId,
      });

      const result = await liveSessionRepository.endSession(
        session._id,
        LiveSessionStatus.COMPLETED,
        new Date(),
      );

      expect(result?.status).toBe(LiveSessionStatus.COMPLETED);
    });

    it("should not terminate the same session twice", async () => {
      const presentationId = createPresentationId();

      const session = await createSession(presentationId, {
        active: true,
      });

      const firstResult = await liveSessionRepository.endSession(
        session._id,
        LiveSessionStatus.COMPLETED,
        new Date(),
      );

      const secondResult = await liveSessionRepository.endSession(
        session._id,
        LiveSessionStatus.CANCELLED,
        new Date(),
      );

      expect(firstResult).not.toBeNull();
      expect(secondResult).toBeNull();
    });

    it("should return null for a nonexistent session", async () => {
      const result = await liveSessionRepository.endSession(
        new Types.ObjectId(),
        LiveSessionStatus.COMPLETED,
        new Date(),
      );

      expect(result).toBeNull();
    });
  });
});
