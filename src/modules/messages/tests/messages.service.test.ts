import mongoose, { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ConversationType, MessageStatus, MessageType } from "../messages.enums.js";
import { conversationRepository } from "../conversation.repository.js";
import { Conversation } from "../conversation.model.js";
import { Message } from "../message.model.js";
import { messagesService } from "../messages.service.js";

describe("MessagesService Integration Tests", () => {
  let ownsDatabaseConnection = false;

  const testParticipantKeys: string[] = [];

  beforeAll(async () => {
    const mongoUri = process.env.MONGODB_TEST_URI;

    if (!mongoUri) {
      throw new Error("MONGODB_TEST_URI is not configured.");
    }

    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
      ownsDatabaseConnection = true;
    }

    if (mongoose.connection.db?.databaseName !== "mbk_test") {
      throw new Error("Tests must run against mbk_test database.");
    }
  });

  afterAll(async () => {
    if (testParticipantKeys.length > 0) {
      const conversations = await Conversation.find({
        participantKey: { $in: testParticipantKeys },
      }).select("_id");

      const conversationIds = conversations.map((conversation) => conversation._id);

      if (conversationIds.length > 0) {
        await Message.deleteMany({
          conversationId: { $in: conversationIds },
        });

        await Conversation.deleteMany({
          _id: { $in: conversationIds },
        });
      }
    }

    if (ownsDatabaseConnection) {
      await mongoose.disconnect();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function createTestConversation() {
    const userA = new Types.ObjectId();
    const userB = new Types.ObjectId();

    const participantKey = [userA.toString(), userB.toString()].sort().join(":");

    testParticipantKeys.push(participantKey);

    const conversation = await messagesService.createDirectConversation(userA, userB);

    return { userA, userB, conversation };
  }

  describe("getMessages() cursor validation", () => {
    it("should reject an invalid cursor", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.getMessages(conversation._id, userA, 30, "invalid-cursor"),
      ).rejects.toMatchObject({
        statusCode: 400,
      });
    });
  });

  describe("createDirectConversation()", () => {
    it("should return the same conversation for concurrent requests", async () => {
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();

      const participantKey = [userA.toString(), userB.toString()].sort().join(":");

      testParticipantKeys.push(participantKey);

      const [conversationA, conversationB] = await Promise.all([
        messagesService.createDirectConversation(userA, userB),
        messagesService.createDirectConversation(userA, userB),
      ]);

      expect(conversationA._id.toString()).toBe(conversationB._id.toString());

      const conversationCount = await Conversation.countDocuments({
        participantKey,
      });

      expect(conversationCount).toBe(1);
    });
  });

  describe("sendTextMessage() transaction tests", () => {
    it("should create a message and update conversation atomically", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Transaction test",
      );

      const savedMessage = await Message.findById(message._id);
      const updatedConversation = await Conversation.findById(conversation._id);

      expect(savedMessage).not.toBeNull();
      expect(updatedConversation?.lastMessageId?.toString()).toBe(message._id.toString());
    });

    it("should reject empty and whitespace-only messages", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(messagesService.sendTextMessage(conversation._id, userA, "")).rejects.toThrow(
        "Message text is required.",
      );

      await expect(messagesService.sendTextMessage(conversation._id, userA, "   ")).rejects.toThrow(
        "Message text is required.",
      );
    });

    it("should reject messages longer than 2000 characters", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendTextMessage(conversation._id, userA, "a".repeat(2001)),
      ).rejects.toThrow("Message cannot exceed 2000 characters.");
    });

    it("should rollback message creation when conversation update fails", async () => {
      const { userA, conversation } = await createTestConversation();

      vi.spyOn(conversationRepository, "updateLastMessage").mockRejectedValueOnce(
        new Error("Database update failed"),
      );

      await expect(
        messagesService.sendTextMessage(conversation._id, userA, "Rollback test"),
      ).rejects.toThrow("Database update failed");

      const messages = await Message.find({
        conversationId: conversation._id,
      });

      const updatedConversation = await Conversation.findById(conversation._id);

      expect(messages).toHaveLength(0);
      expect(updatedConversation?.lastMessageId).toBeUndefined();
    });
  });

  describe("sendMediaMessage() transaction tests", () => {
    it("should create an image message and update conversation", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendMediaMessage(
        conversation._id,
        userA,
        MessageType.IMAGE,
        {
          url: "https://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
          width: 800,
          height: 600,
          format: "jpg",
          bytes: 100000,
        },
      );

      const savedMessage = await Message.findById(message._id);
      const updatedConversation = await Conversation.findById(conversation._id);

      expect(savedMessage?.type).toBe(MessageType.IMAGE);
      expect(savedMessage?.media?.resourceType).toBe("image");
      expect(updatedConversation?.lastMessageId?.toString()).toBe(message._id.toString());
    });

    it("should reject an invalid media URL", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "not-a-valid-url",
          publicId: "mbk/test-image",
          resourceType: "image",
        }),
      ).rejects.toThrow("Invalid media URL.");
    });

    it("should reject an unsupported media URL protocol", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "ftp://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
        }),
      ).rejects.toThrow("Invalid media URL protocol.");
    });

    it("should reject invalid media width", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "https://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
          width: 0,
        }),
      ).rejects.toThrow("Media dimensions must be positive integers.");
    });

    it("should reject invalid media height", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "https://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
          height: -600,
        }),
      ).rejects.toThrow("Media dimensions must be positive integers.");
    });

    it("should reject invalid media bytes", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "https://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
          bytes: -100,
        }),
      ).rejects.toThrow("Media size must be a positive integer.");
    });

    it("should reject an empty media format", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "https://example.com/image.jpg",
          publicId: "mbk/test-image",
          resourceType: "image",
          format: " ",
        }),
      ).rejects.toThrow("Invalid media format.");
    });

    it("should create a video message with valid metadata", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendMediaMessage(
        conversation._id,
        userA,
        MessageType.VIDEO,
        {
          url: "https://example.com/video.mp4",
          publicId: "mbk/test-video",
          resourceType: "video",
          width: 1280,
          height: 720,
          format: "mp4",
          bytes: 500000,
        },
      );

      expect(message.type).toBe(MessageType.VIDEO);
      expect(message.media?.resourceType).toBe("video");
      expect(message.media?.format).toBe("mp4");
    });

    it("should reject media with mismatched resource type", async () => {
      const { userA, conversation } = await createTestConversation();

      await expect(
        messagesService.sendMediaMessage(conversation._id, userA, MessageType.IMAGE, {
          url: "https://example.com/video.mp4",
          publicId: "mbk/test-video",
          resourceType: "video",
        }),
      ).rejects.toThrow("Media resource type does not match message type.");
    });
  });

  describe("getUserConversations() pagination tests", () => {
    it("should return only conversations belonging to the user", async () => {
      const userA = new Types.ObjectId();
      const userB = new Types.ObjectId();
      const userC = new Types.ObjectId();

      const keyAB = [userA.toString(), userB.toString()].sort().join(":");
      const keyBC = [userB.toString(), userC.toString()].sort().join(":");

      testParticipantKeys.push(keyAB, keyBC);

      await messagesService.createDirectConversation(userA, userB);
      await messagesService.createDirectConversation(userB, userC);

      const result = await messagesService.getUserConversations(userA);

      expect(result.conversations).toHaveLength(1);
      expect(result.conversations[0].participants.some((id) => id.equals(userA))).toBe(true);
    });

    it("should reject an invalid conversation cursor", async () => {
      const { userA } = await createTestConversation();

      await expect(
        messagesService.getUserConversations(userA, 20, "invalid-cursor"),
      ).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it("should paginate conversations without duplicates", async () => {
      const userA = new Types.ObjectId();
      const conversations = [];

      for (let index = 0; index < 3; index++) {
        const otherUser = new Types.ObjectId();

        const participantKey = [userA.toString(), otherUser.toString()].sort().join(":");

        testParticipantKeys.push(participantKey);

        const conversation = await messagesService.createDirectConversation(userA, otherUser);

        conversations.push(conversation);
      }

      const firstPage = await messagesService.getUserConversations(userA, 2);

      expect(firstPage.conversations).toHaveLength(2);
      expect(firstPage.hasNextPage).toBe(true);
      expect(firstPage.nextCursor).toBeDefined();

      const secondPage = await messagesService.getUserConversations(userA, 2, firstPage.nextCursor);

      expect(secondPage.conversations).toHaveLength(1);
      expect(secondPage.hasNextPage).toBe(false);

      const allIds = [...firstPage.conversations, ...secondPage.conversations].map((conversation) =>
        conversation._id.toString(),
      );

      expect(new Set(allIds).size).toBe(3);
    });

    it("should use the default limit when limit is invalid", async () => {
      const userA = new Types.ObjectId();

      const conversations = Array.from({ length: 21 }, () => {
        const otherUser = new Types.ObjectId();

        const participantKey = [userA.toString(), otherUser.toString()].sort().join(":");

        testParticipantKeys.push(participantKey);

        return {
          participants: [userA, otherUser],
          participantKey,
          type: ConversationType.DIRECT,
        };
      });

      await Conversation.insertMany(conversations);

      const result = await messagesService.getUserConversations(userA, Number.NaN);

      expect(result.conversations).toHaveLength(20);
      expect(result.hasNextPage).toBe(true);
    });
  });

  describe("deleteMessage()", () => {
    it("should allow a sender to delete their own message", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Message to delete",
      );

      const deletedMessage = await messagesService.deleteMessage(message._id, userA);

      expect(deletedMessage._id.toString()).toBe(message._id.toString());

      const remainingMessage = await Message.findById(message._id);

      expect(remainingMessage).toBeNull();
    });

    it("should replace the last message when it is deleted", async () => {
      const { userA, conversation } = await createTestConversation();

      const firstMessage = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "First message",
      );

      const secondMessage = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Second message",
      );

      await messagesService.deleteMessage(secondMessage._id, userA);

      const updatedConversation = await Conversation.findById(conversation._id);

      expect(updatedConversation?.lastMessageId?.toString()).toBe(firstMessage._id.toString());

      expect(updatedConversation?.lastMessageAt?.getTime()).toBe(firstMessage.createdAt?.getTime());
    });

    it("should not change the last message when an older message is deleted", async () => {
      const { userA, conversation } = await createTestConversation();

      const firstMessage = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Older message",
      );

      const secondMessage = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Latest message",
      );

      await messagesService.deleteMessage(firstMessage._id, userA);

      const updatedConversation = await Conversation.findById(conversation._id);

      expect(updatedConversation?.lastMessageId?.toString()).toBe(secondMessage._id.toString());
    });

    it("should clear last message fields when the only message is deleted", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Only message",
      );

      await messagesService.deleteMessage(message._id, userA);

      const updatedConversation = await Conversation.findById(conversation._id);

      expect(updatedConversation?.lastMessageId).toBeUndefined();
      expect(updatedConversation?.lastMessageAt).toBeUndefined();
    });

    it("should prevent a user from deleting another user's message", async () => {
      const { userA, userB, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "This message belongs to user A",
      );

      await expect(messagesService.deleteMessage(message._id, userB)).rejects.toThrow(
        "You can only delete your own messages.",
      );

      const existingMessage = await Message.findById(message._id);

      expect(existingMessage).not.toBeNull();
    });
  });

  describe("Message Status Transitions", () => {
    it("should mark a SENT message as DELIVERED", async () => {
      const { userA, userB, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Delivery test",
      );

      const deliveredMessage = await messagesService.markMessageAsDelivered(message._id, userB);

      expect(deliveredMessage.status).toBe(MessageStatus.DELIVERED);
    });

    it("should handle concurrent delivery requests", async () => {
      const { userA, userB, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Concurrent delivery test",
      );

      const results = await Promise.all([
        messagesService.markMessageAsDelivered(message._id, userB),
        messagesService.markMessageAsDelivered(message._id, userB),
      ]);

      expect(results).toHaveLength(2);

      expect(results.every((result) => result.status === MessageStatus.DELIVERED)).toBe(true);

      const savedMessage = await Message.findById(message._id);

      expect(savedMessage?.status).toBe(MessageStatus.DELIVERED);
    });

    it("should mark a DELIVERED message as READ", async () => {
      const { userA, userB, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(conversation._id, userA, "Read test");

      await messagesService.markMessageAsDelivered(message._id, userB);

      const readMessage = await messagesService.markMessageAsRead(message._id, userB);

      expect(readMessage.status).toBe(MessageStatus.READ);
    });

    it("should handle concurrent read requests", async () => {
      const { userA, userB, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Concurrent read test",
      );

      await messagesService.markMessageAsDelivered(message._id, userB);

      const results = await Promise.all([
        messagesService.markMessageAsRead(message._id, userB),
        messagesService.markMessageAsRead(message._id, userB),
      ]);

      expect(results).toHaveLength(2);

      expect(results.every((result) => result.status === MessageStatus.READ)).toBe(true);

      const savedMessage = await Message.findById(message._id);

      expect(savedMessage?.status).toBe(MessageStatus.READ);
    });

    it("should prevent the sender from changing their own message status", async () => {
      const { userA, conversation } = await createTestConversation();

      const message = await messagesService.sendTextMessage(
        conversation._id,
        userA,
        "Sender authorization test",
      );

      await expect(messagesService.markMessageAsDelivered(message._id, userA)).rejects.toThrow(
        "The sender cannot mark their own message as delivered.",
      );

      await expect(messagesService.markMessageAsRead(message._id, userA)).rejects.toThrow(
        "The sender cannot mark their own message as read.",
      );

      const savedMessage = await Message.findById(message._id);

      expect(savedMessage?.status).toBe(MessageStatus.SENT);
    });
  });

  describe("getMessages() limit validation", () => {
    it("should use the default limit when limit is NaN", async () => {
      const { userA, conversation } = await createTestConversation();

      await Message.insertMany(
        Array.from({ length: 31 }, (_, index) => ({
          conversationId: conversation._id,
          senderId: userA,
          type: MessageType.TEXT,
          text: `Test message ${index}`,
          status: MessageStatus.SENT,
          createdAt: new Date(Date.now() + index * 1000),
          updatedAt: new Date(Date.now() + index * 1000),
        })),
      );

      const result = await messagesService.getMessages(conversation._id, userA, Number.NaN);

      expect(result.messages).toHaveLength(30);
      expect(result.hasNextPage).toBe(true);
    });

    it("should enforce a minimum limit of 1", async () => {
      const { userA, conversation } = await createTestConversation();

      await Message.insertMany(
        Array.from({ length: 2 }, (_, index) => ({
          conversationId: conversation._id,
          senderId: userA,
          type: MessageType.TEXT,
          text: `Test message ${index}`,
          status: MessageStatus.SENT,
        })),
      );
      const result = await messagesService.getMessages(conversation._id, userA, -5);

      expect(result.messages).toHaveLength(1);
      expect(result.hasNextPage).toBe(true);
    });

    it("should enforce a maximum limit of 50", async () => {
      const { userA, conversation } = await createTestConversation();

      await Message.insertMany(
        Array.from({ length: 51 }, (_, index) => ({
          conversationId: conversation._id,
          senderId: userA,
          type: MessageType.TEXT,
          text: `Test message ${index}`,
          status: MessageStatus.SENT,
          createdAt: new Date(Date.now() + index * 1000),
          updatedAt: new Date(Date.now() + index * 1000),
        })),
      );
      const result = await messagesService.getMessages(conversation._id, userA, 100);
      expect(result.messages).toHaveLength(50);
      expect(result.hasNextPage).toBe(true);
    });
    it("should accept a valid cursor and return the next page", async () => {
      const { userA, conversation } = await createTestConversation();

      await Message.insertMany(
        Array.from({ length: 3 }, (_, index) => ({
          conversationId: conversation._id,
          senderId: userA,
          type: MessageType.TEXT,
          text: `Message ${index + 1}`,
          status: MessageStatus.SENT,
          createdAt: new Date(Date.now() + index * 1000),
          updatedAt: new Date(Date.now() + index * 1000),
        })),
      );

      const firstPage = await messagesService.getMessages(conversation._id, userA, 2);

      expect(firstPage.messages).toHaveLength(2);
      expect(firstPage.nextCursor).toBeDefined();

      const secondPage = await messagesService.getMessages(
        conversation._id,
        userA,
        2,
        firstPage.nextCursor,
      );

      expect(secondPage.messages).toHaveLength(1);
      expect(secondPage.hasNextPage).toBe(false);
    });
  });

  it("should rollback deletion when conversation update fails", async () => {
    const { userA, conversation } = await createTestConversation();

    const message = await messagesService.sendTextMessage(
      conversation._id,
      userA,
      "Delete rollback test",
    );

    vi.spyOn(conversationRepository, "replaceLastMessageIfCurrent").mockResolvedValueOnce(null);

    await expect(messagesService.deleteMessage(message._id, userA)).rejects.toThrow(
      "Failed to update conversation after deleting message.",
    );

    const savedMessage = await Message.findById(message._id);
    const savedConversation = await Conversation.findById(conversation._id);

    expect(savedMessage).not.toBeNull();
    expect(savedConversation?.lastMessageId?.toString()).toBe(message._id.toString());
  });
});
