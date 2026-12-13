import mongoose, { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Message } from "../message.model.js";
import { messageRepository } from "../message.repository.js";
import { MessageStatus, MessageType } from "../messages.enums.js";

describe("MessageRepository Integration Tests", () => {
  let ownsDatabaseConnection = false;

  const testConversationIds: Types.ObjectId[] = [];

  const senderId = new Types.ObjectId();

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
        await Message.deleteMany({
          conversationId: { $in: testConversationIds },
        });
      }
    } finally {
      if (ownsDatabaseConnection) {
        await mongoose.disconnect();
      }
    }
  });

  describe("create()", () => {
    it("should create a message successfully", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const message = await messageRepository.create({
        conversationId,
        senderId,
        type: MessageType.TEXT,
        text: "Hello MBK",
        status: MessageStatus.SENT,
      });

      expect(message._id).toBeDefined();
      expect(message.conversationId.toString()).toBe(conversationId.toString());
      expect(message.text).toBe("Hello MBK");
      expect(message.status).toBe(MessageStatus.SENT);
    });
  });

  describe("findByConversation()", () => {
    it("should return messages in descending order", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const messages = await Message.create([
        {
          conversationId,
          senderId,
          type: MessageType.TEXT,
          text: "First",
          status: MessageStatus.SENT,
        },
        {
          conversationId,
          senderId,
          type: MessageType.TEXT,
          text: "Second",
          status: MessageStatus.SENT,
        },
        {
          conversationId,
          senderId,
          type: MessageType.TEXT,
          text: "Third",
          status: MessageStatus.SENT,
        },
      ]);

      const result = await messageRepository.findByConversation(conversationId, 10);

      expect(result).toHaveLength(3);

      expect(result[0]._id.toString()).toBe(messages[2]._id.toString());

      expect(result[2]._id.toString()).toBe(messages[0]._id.toString());
    });

    it("should paginate messages with identical timestamps without skipping records", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const createdAt = new Date("2026-12-01T10:00:00.000Z");

      const ids = [
        new Types.ObjectId("674f12345678901234567890"),
        new Types.ObjectId("674f12345678901234567891"),
        new Types.ObjectId("674f12345678901234567892"),
      ];

      await Message.collection.insertMany(
        ids.map((id, index) => ({
          _id: id,
          conversationId,
          senderId,
          type: MessageType.TEXT,
          text: `Message ${index + 1}`,
          status: MessageStatus.SENT,
          createdAt,
          updatedAt: createdAt,
        })),
      );

      const firstPage = await messageRepository.findByConversation(conversationId, 2);

      expect(firstPage).toHaveLength(2);

      const lastMessage = firstPage[1];

      const secondPage = await messageRepository.findByConversation(conversationId, 2, {
        createdAt: lastMessage.createdAt!,
        id: lastMessage._id,
      });

      expect(secondPage).toHaveLength(1);

      const allReturnedIds = [...firstPage, ...secondPage].map((message) => message._id.toString());

      expect(new Set(allReturnedIds).size).toBe(3);
      expect(allReturnedIds).toContain(ids[0].toString());
      expect(allReturnedIds).toContain(ids[1].toString());
      expect(allReturnedIds).toContain(ids[2].toString());
    });
  });

  describe("transitionStatus()", () => {
    it("should transition SENT to DELIVERED", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const message = await messageRepository.create({
        conversationId,
        senderId,
        type: MessageType.TEXT,
        text: "Status test",
        status: MessageStatus.SENT,
      });

      const updatedMessage = await messageRepository.transitionStatus(
        message._id,
        MessageStatus.SENT,
        MessageStatus.DELIVERED,
      );

      expect(updatedMessage?.status).toBe(MessageStatus.DELIVERED);
    });

    it("should reject an invalid expected status", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const message = await messageRepository.create({
        conversationId,
        senderId,
        type: MessageType.TEXT,
        text: "Invalid transition test",
        status: MessageStatus.SENT,
      });

      const result = await messageRepository.transitionStatus(
        message._id,
        MessageStatus.DELIVERED,
        MessageStatus.READ,
      );

      expect(result).toBeNull();
    });

    it("should allow only one concurrent SENT to DELIVERED transition", async () => {
      const conversationId = new Types.ObjectId();
      testConversationIds.push(conversationId);

      const message = await messageRepository.create({
        conversationId,
        senderId,
        type: MessageType.TEXT,
        text: "Concurrent transition test",
        status: MessageStatus.SENT,
      });

      const results = await Promise.all([
        messageRepository.transitionStatus(
          message._id,
          MessageStatus.SENT,
          MessageStatus.DELIVERED,
        ),
        messageRepository.transitionStatus(
          message._id,
          MessageStatus.SENT,
          MessageStatus.DELIVERED,
        ),
      ]);

      const successfulUpdates = results.filter((result) => result !== null);

      expect(successfulUpdates).toHaveLength(1);
    });
  });
});
