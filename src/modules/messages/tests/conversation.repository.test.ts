import mongoose, { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Conversation } from "../conversation.model.js";
import { conversationRepository } from "../conversation.repository.js";
import { ConversationType } from "../messages.enums.js";

describe("ConversationRepository Integration Tests", () => {
  let ownsDatabaseConnection = false;

  const testConversationIds: Types.ObjectId[] = [];

  const userId = new Types.ObjectId();
  const secondUserId = new Types.ObjectId();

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
  });

  afterAll(async () => {
    try {
      if (testConversationIds.length > 0) {
        await Conversation.deleteMany({
          _id: { $in: testConversationIds },
        });
      }
    } finally {
      if (ownsDatabaseConnection) {
        await mongoose.disconnect();
      }
    }
  });

  describe("create()", () => {
    it("should create a direct conversation successfully", async () => {
      const firstUserId = new Types.ObjectId();
      const otherUserId = new Types.ObjectId();

      const participantKey = [firstUserId.toString(), otherUserId.toString()].sort().join(":");

      const conversation = await conversationRepository.create({
        participants: [firstUserId, otherUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      expect(conversation._id).toBeDefined();
      expect(conversation.participants).toHaveLength(2);
      expect(conversation.participantKey).toBe(participantKey);
      expect(conversation.type).toBe(ConversationType.DIRECT);
    });
  });

  describe("findByParticipantKey()", () => {
    it("should find a conversation using its participant key", async () => {
      const firstUserId = new Types.ObjectId();
      const otherUserId = new Types.ObjectId();

      const participantKey = [firstUserId.toString(), otherUserId.toString()].sort().join(":");

      const conversation = await conversationRepository.create({
        participants: [firstUserId, otherUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      const result = await conversationRepository.findByParticipantKey(participantKey);

      expect(result).not.toBeNull();
      expect(result?._id.toString()).toBe(conversation._id.toString());
    });

    it("should return null for an unknown participant key", async () => {
      const result = await conversationRepository.findByParticipantKey(
        `unknown:${new Types.ObjectId()}`,
      );

      expect(result).toBeNull();
    });
  });

  describe("findByUserIdPaginated()", () => {
    it("should return only conversations belonging to the user", async () => {
      const currentUserId = new Types.ObjectId();
      const otherUserId = new Types.ObjectId();

      const ownKey = [currentUserId.toString(), otherUserId.toString()].sort().join(":");

      const ownConversation = await conversationRepository.create({
        participants: [currentUserId, otherUserId],
        participantKey: ownKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(ownConversation._id);

      const outsiderId = new Types.ObjectId();
      const outsiderOtherId = new Types.ObjectId();

      const outsiderKey = [outsiderId.toString(), outsiderOtherId.toString()].sort().join(":");

      const outsiderConversation = await conversationRepository.create({
        participants: [outsiderId, outsiderOtherId],
        participantKey: outsiderKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(outsiderConversation._id);

      const result = await conversationRepository.findByUserIdPaginated(currentUserId, 10);

      expect(
        result.some(
          (conversation) => conversation._id.toString() === ownConversation._id.toString(),
        ),
      ).toBe(true);

      expect(
        result.some(
          (conversation) => conversation._id.toString() === outsiderConversation._id.toString(),
        ),
      ).toBe(false);
    });

    it("should paginate conversations with identical timestamps without duplicates", async () => {
      const createdAt = new Date("2026-12-01T10:00:00.000Z");

      const ids = [
        new Types.ObjectId("674f12345678901234567890"),
        new Types.ObjectId("674f12345678901234567891"),
        new Types.ObjectId("674f12345678901234567892"),
      ];

      const participantKeyPrefix = `pagination-${new Types.ObjectId()}`;

      await Conversation.collection.insertMany(
        ids.map((id, index) => ({
          _id: id,
          participants: [userId, secondUserId],
          participantKey: `${participantKeyPrefix}-${index}`,
          type: ConversationType.DIRECT,
          createdAt,
          updatedAt: createdAt,
        })),
      );

      testConversationIds.push(...ids);

      const firstPage = await conversationRepository.findByUserIdPaginated(userId, 2);

      expect(firstPage).toHaveLength(2);

      const lastConversation = firstPage[1];

      const secondPage = await conversationRepository.findByUserIdPaginated(userId, 2, {
        updatedAt: lastConversation.updatedAt!,
        id: lastConversation._id,
      });

      expect(secondPage).toHaveLength(1);

      const returnedIds = [...firstPage, ...secondPage].map((conversation) =>
        conversation._id.toString(),
      );

      expect(new Set(returnedIds).size).toBe(3);

      for (const id of ids) {
        expect(returnedIds).toContain(id.toString());
      }
    });
  });

  describe("updateLastMessage()", () => {
    it("should update the conversation's last message", async () => {
      const participantKey = `last-message-${new Types.ObjectId()}`;

      const conversation = await conversationRepository.create({
        participants: [userId, secondUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      const messageId = new Types.ObjectId();
      const messageDate = new Date("2026-12-01T10:00:00.000Z");

      const updated = await conversationRepository.updateLastMessage(
        conversation._id,
        messageId,
        messageDate,
      );

      expect(updated).not.toBeNull();
      expect(updated?.lastMessageId?.toString()).toBe(messageId.toString());
      expect(updated?.lastMessageAt?.getTime()).toBe(messageDate.getTime());
    });

    it("should not allow an older message to replace a newer message", async () => {
      const participantKey = `newer-message-${new Types.ObjectId()}`;

      const conversation = await conversationRepository.create({
        participants: [userId, secondUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      const olderMessageId = new Types.ObjectId();
      const newerMessageId = new Types.ObjectId();

      const olderDate = new Date("2026-12-01T10:00:00.000Z");
      const newerDate = new Date("2026-12-01T10:05:00.000Z");

      await conversationRepository.updateLastMessage(conversation._id, newerMessageId, newerDate);

      const staleUpdate = await conversationRepository.updateLastMessage(
        conversation._id,
        olderMessageId,
        olderDate,
      );

      const currentConversation = await conversationRepository.findById(conversation._id);

      expect(staleUpdate).toBeNull();

      expect(currentConversation?.lastMessageId?.toString()).toBe(newerMessageId.toString());
    });

    it("should preserve the newest message during concurrent updates", async () => {
      const participantKey = `concurrent-${new Types.ObjectId()}`;

      const conversation = await conversationRepository.create({
        participants: [userId, secondUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      const olderMessageId = new Types.ObjectId();
      const newerMessageId = new Types.ObjectId();

      const olderDate = new Date("2026-12-01T10:00:00.000Z");
      const newerDate = new Date("2026-12-01T10:05:00.000Z");

      await Promise.all([
        conversationRepository.updateLastMessage(conversation._id, olderMessageId, olderDate),
        conversationRepository.updateLastMessage(conversation._id, newerMessageId, newerDate),
      ]);

      const finalConversation = await conversationRepository.findById(conversation._id);

      expect(finalConversation?.lastMessageAt?.getTime()).toBe(newerDate.getTime());

      expect(finalConversation?.lastMessageId?.toString()).toBe(newerMessageId.toString());
    });
  });

  describe("replaceLastMessageIfCurrent()", () => {
    it("should replace the deleted last message with the next message", async () => {
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();
      const oldMessageId = new Types.ObjectId();
      const nextMessageId = new Types.ObjectId();
      const createdAt = new Date();

      const participantKey = [userA.toString(), userB.toString()].sort().join(":");

      const conversation = await conversationRepository.create({
        participants: [userA, userB],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      await Conversation.updateOne(
        { _id: conversation._id },
        {
          $set: {
            lastMessageId: oldMessageId,
            lastMessageAt: createdAt,
          },
        },
      );

      const result = await conversationRepository.replaceLastMessageIfCurrent(
        conversation._id,
        oldMessageId,
        {
          id: nextMessageId,
          createdAt: new Date(createdAt.getTime() + 1000),
        },
      );

      expect(result?.lastMessageId?.toString()).toBe(nextMessageId.toString());
    });

    it("should not replace a last message that has already changed", async () => {
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();
      const currentMessageId = new Types.ObjectId();
      const deletedMessageId = new Types.ObjectId();

      const participantKey = [userA.toString(), userB.toString()].sort().join(":");

      const conversation = await conversationRepository.create({
        participants: [userA, userB],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      await Conversation.updateOne(
        { _id: conversation._id },
        { $set: { lastMessageId: currentMessageId } },
      );

      const result = await conversationRepository.replaceLastMessageIfCurrent(
        conversation._id,
        deletedMessageId,
        {
          id: new Types.ObjectId(),
          createdAt: new Date(),
        },
      );

      expect(result).toBeNull();
    });

    it("should clear last message fields when no messages remain", async () => {
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();
      const oldMessageId = new Types.ObjectId();

      const participantKey = [userA.toString(), userB.toString()].sort().join(":");

      const conversation = await conversationRepository.create({
        participants: [userA, userB],
        participantKey,
        type: ConversationType.DIRECT,
      });

      testConversationIds.push(conversation._id);

      await Conversation.updateOne(
        { _id: conversation._id },
        {
          $set: {
            lastMessageId: oldMessageId,
            lastMessageAt: new Date(),
          },
        },
      );

      const result = await conversationRepository.replaceLastMessageIfCurrent(
        conversation._id,
        oldMessageId,
      );

      expect(result?.lastMessageId).toBeUndefined();
      expect(result?.lastMessageAt).toBeUndefined();
    });
  });
});
