import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import request from "supertest";

import app, { API_PREFIX } from "../../../app.js";

import { createTestUser } from "../../../tests/helpers/user.helper.js";
import { createTestAuth } from "../../../tests/helpers/auth.helper.js";

import { User } from "../../users/user.model.js";
import { Message } from "../message.model.js";
import { Conversation } from "../conversation.model.js";

import { MessageStatus, MessageType } from "../messages.enums.js";
import type { IUser } from "../../users/user.types.js";

describe("Messages Integration Tests", () => {
  let owner: IUser;
  let recipient: IUser;
  let outsider: IUser;

  let ownerAuth: string;
  let recipientAuth: string;
  let outsiderAuth: string;

  let conversationId: string;
  let ownsDatabaseConnection = false;

  const messagesUrl = `${API_PREFIX}/messages`;

  const createMessage = async (text = "Integration test message.") => {
    return request(app)
      .post(`${messagesUrl}/conversations/${conversationId}/messages`)
      .set("Authorization", ownerAuth)
      .send({
        type: MessageType.TEXT,
        text,
      });
  };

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
    recipient = await createTestUser();
    outsider = await createTestUser();

    ownerAuth = createTestAuth(owner).authorization;
    recipientAuth = createTestAuth(recipient).authorization;
    outsiderAuth = createTestAuth(outsider).authorization;

    const response = await request(app)
      .post(`${messagesUrl}/conversations`)
      .set("Authorization", ownerAuth)
      .send({
        otherUserId: recipient._id.toString(),
      });

    if (response.status !== 201) {
      throw new Error("Failed to create test conversation.");
    }

    conversationId = response.body.data._id;
  });

  afterAll(async () => {
    try {
      const userIds = [owner?._id, recipient?._id, outsider?._id].filter(Boolean);

      const conversations = await Conversation.find({
        participants: { $in: userIds },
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

      if (userIds.length > 0) {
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
      const response = await request(app).get(`${messagesUrl}/conversations`);

      expect(response.status).toBe(401);
    });
  });

  describe("POST /messages/conversations", () => {
    it("should create a direct conversation successfully", async () => {
      const anotherUser = await createTestUser();

      try {
        const response = await request(app)
          .post(`${messagesUrl}/conversations`)
          .set("Authorization", ownerAuth)
          .send({
            otherUserId: anotherUser._id.toString(),
          });

        expect(response.status).toBe(201);
        expect(response.body.success).toBe(true);
        expect(response.body.data.participants).toHaveLength(2);
      } finally {
        await Conversation.deleteMany({
          participants: { $all: [owner._id, anotherUser._id] },
        });

        await User.deleteOne({ _id: anotherUser._id });
      }
    });

    it("should return the existing conversation instead of creating a duplicate", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations`)
        .set("Authorization", ownerAuth)
        .send({
          otherUserId: recipient._id.toString(),
        });

      expect(response.status).toBe(201);
      expect(response.body.data._id).toBe(conversationId);

      const count = await Conversation.countDocuments({
        participants: { $all: [owner._id, recipient._id] },
      });

      expect(count).toBe(1);
    });

    it("should reject creating a conversation with yourself", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations`)
        .set("Authorization", ownerAuth)
        .send({
          otherUserId: owner._id.toString(),
        });

      expect(response.status).toBe(400);
    });

    it("should reject an invalid otherUserId", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations`)
        .set("Authorization", ownerAuth)
        .send({
          otherUserId: "invalid-id",
        });

      expect(response.status).toBe(400);
    });
  });

  describe("GET /messages/conversations", () => {
    it("should retrieve the authenticated user's conversations", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data.conversations)).toBe(true);

      expect(
        response.body.data.conversations.some(
          (conversation: { _id: string }) => conversation._id === conversationId,
        ),
      ).toBe(true);
    });

    it("should not return another user's conversations", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(200);
      expect(response.body.data.conversations).toHaveLength(0);
    });

    it("should reject a limit greater than 50", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations?limit=51`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });

    it("should reject an invalid limit", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations?limit=abc`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });

    it("should reject an invalid cursor", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations?cursor=invalid`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });
  });

  describe("GET /messages/conversations/:conversationId", () => {
    it("should allow a participant to retrieve the conversation", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data._id).toBe(conversationId);
    });

    it("should reject a non-participant", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(403);
    });

    it("should reject an invalid conversation ID", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/invalid-id`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });
  });

  describe("POST /messages/conversations/:conversationId/messages", () => {
    it("should send a text message successfully", async () => {
      const response = await createMessage("Hello from integration test.");

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);

      expect(response.body.data).toMatchObject({
        conversationId,
        senderId: owner._id.toString(),
        type: MessageType.TEXT,
        text: "Hello from integration test.",
        status: MessageStatus.SENT,
      });
    });

    it("should reject an empty message", async () => {
      const response = await createMessage("   ");

      expect(response.status).toBe(400);
    });

    it("should reject a message longer than 2000 characters", async () => {
      const response = await createMessage("A".repeat(2001));

      expect(response.status).toBe(400);
    });

    it("should reject a missing message text", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations/${conversationId}/messages`)
        .set("Authorization", ownerAuth)
        .send({
          type: MessageType.TEXT,
        });

      expect(response.status).toBe(400);
    });

    it("should reject a non-text message type in V1", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations/${conversationId}/messages`)
        .set("Authorization", ownerAuth)
        .send({
          type: MessageType.IMAGE,
          text: "Unsupported media message.",
        });

      expect(response.status).toBe(400);
    });

    it("should reject a non-participant sending a message", async () => {
      const response = await request(app)
        .post(`${messagesUrl}/conversations/${conversationId}/messages`)
        .set("Authorization", outsiderAuth)
        .send({
          type: MessageType.TEXT,
          text: "Unauthorized message.",
        });

      expect(response.status).toBe(403);
    });
  });

  describe("GET /messages/conversations/:conversationId/messages", () => {
    it("should retrieve conversation messages", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}/messages`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data.messages)).toBe(true);
    });

    it("should reject a non-participant", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}/messages`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(403);
    });

    it("should reject an invalid message cursor", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}/messages?cursor=invalid`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });

    it("should reject a limit greater than 50", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/${conversationId}/messages?limit=51`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });

    it("should reject an invalid conversation ID", async () => {
      const response = await request(app)
        .get(`${messagesUrl}/conversations/invalid-id/messages`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });
  });

  describe("PATCH /messages/:messageId/delivered", () => {
    it("should allow the recipient to mark a message as delivered", async () => {
      const sentResponse = await createMessage("Delivery status test.");

      const messageId = sentResponse.body.data._id;

      const response = await request(app)
        .patch(`${messagesUrl}/${messageId}/delivered`)
        .set("Authorization", recipientAuth);

      expect(response.status).toBe(200);
      expect(response.body.data.status).toBe(MessageStatus.DELIVERED);
    });

    it("should reject the sender marking their own message as delivered", async () => {
      const sentResponse = await createMessage("Sender delivery test.");

      const messageId = sentResponse.body.data._id;

      const response = await request(app)
        .patch(`${messagesUrl}/${messageId}/delivered`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });

    it("should reject a non-participant", async () => {
      const sentResponse = await createMessage("Unauthorized delivery test.");

      const response = await request(app)
        .patch(`${messagesUrl}/${sentResponse.body.data._id}/delivered`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(403);
    });
  });

  describe("PATCH /messages/:messageId/read", () => {
    it("should allow the recipient to mark a delivered message as read", async () => {
      const sentResponse = await createMessage("Read status test.");

      const messageId = sentResponse.body.data._id;

      const deliveredResponse = await request(app)
        .patch(`${messagesUrl}/${messageId}/delivered`)
        .set("Authorization", recipientAuth);

      expect(deliveredResponse.status).toBe(200);

      const response = await request(app)
        .patch(`${messagesUrl}/${messageId}/read`)
        .set("Authorization", recipientAuth);

      expect(response.status).toBe(200);
      expect(response.body.data.status).toBe(MessageStatus.READ);
    });

    it("should reject marking a SENT message as read before delivery", async () => {
      const sentResponse = await createMessage("Read before delivery test.");

      const response = await request(app)
        .patch(`${messagesUrl}/${sentResponse.body.data._id}/read`)
        .set("Authorization", recipientAuth);

      expect(response.status).toBe(400);
    });

    it("should reject the sender marking their own message as read", async () => {
      const sentResponse = await createMessage("Sender read test.");

      const response = await request(app)
        .patch(`${messagesUrl}/${sentResponse.body.data._id}/read`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });
  });

  describe("DELETE /messages/:messageId", () => {
    it("should allow the sender to delete their own message", async () => {
      const sentResponse = await createMessage("Message to delete.");

      const messageId = sentResponse.body.data._id;

      const response = await request(app)
        .delete(`${messagesUrl}/${messageId}`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      const deletedMessage = await Message.findById(messageId);

      expect(deletedMessage).toBeNull();
    });

    it("should reject another participant deleting the sender's message", async () => {
      const sentResponse = await createMessage("Unauthorized deletion test.");

      const response = await request(app)
        .delete(`${messagesUrl}/${sentResponse.body.data._id}`)
        .set("Authorization", recipientAuth);

      expect(response.status).toBe(403);
    });

    it("should reject a non-participant deleting a message", async () => {
      const sentResponse = await createMessage("Outsider deletion test.");

      const response = await request(app)
        .delete(`${messagesUrl}/${sentResponse.body.data._id}`)
        .set("Authorization", outsiderAuth);

      expect(response.status).toBe(403);
    });

    it("should reject an invalid message ID", async () => {
      const response = await request(app)
        .delete(`${messagesUrl}/invalid-id`)
        .set("Authorization", ownerAuth);

      expect(response.status).toBe(400);
    });
  });
});
