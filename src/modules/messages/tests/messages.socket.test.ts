import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { io as createSocketClient } from "socket.io-client";
import type { Socket as ClientSocket } from "socket.io-client";

import app, { API_PREFIX } from "../../../app.js";
import { initializeSocket } from "../../../sockets/socket.server.js";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAck,
  MessageSendAck,
  SocketMessage,
} from "../../../sockets/socket.types.js";

import { createTestUser } from "../../../tests/helpers/user.helper.js";
import { createTestAuth } from "../../../tests/helpers/auth.helper.js";

import { User } from "../../users/user.model.js";
import { Message } from "../message.model.js";
import { Conversation } from "../conversation.model.js";

import { MessageStatus, MessageType } from "../messages.enums.js";
import type { IUser } from "../../users/user.types.js";

type TestSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

const emitAck = <T>(emit: (ack: (response: T) => void) => void): Promise<T> => {
  return new Promise((resolve) => emit(resolve));
};

describe("Messages Socket.IO Integration Tests", () => {
  let owner!: IUser;
  let recipient!: IUser;
  let outsider!: IUser;

  let ownerToken = "";
  let recipientToken = "";
  let outsiderToken = "";

  let conversationId = "";
  let socketUrl = "";

  let ownsDatabaseConnection = false;

  const httpServer = createServer(app);
  let ioServer!: ReturnType<typeof initializeSocket>;

  const clients: TestSocket[] = [];

  const connectSocket = (token?: string): Promise<TestSocket> => {
    return new Promise((resolve, reject) => {
      const socket = createSocketClient(socketUrl, {
        auth: token ? { token } : {},
        autoConnect: false,
        reconnection: false,
        transports: ["websocket"],
      });

      socket.once("connect", () => {
        clients.push(socket);
        resolve(socket);
      });

      socket.once("connect_error", (error) => {
        socket.close();
        reject(error);
      });

      socket.connect();
    });
  };

  const joinConversation = async (socket: TestSocket, id = conversationId) => {
    return emitAck<SocketAck>((ack) => {
      socket.emit("message:conversation:join", { conversationId: id }, ack);
    });
  };

  const leaveConversation = async (socket: TestSocket, id = conversationId) => {
    return emitAck<SocketAck>((ack) => {
      socket.emit("message:conversation:leave", { conversationId: id }, ack);
    });
  };

  const sendMessage = async (socket: TestSocket, text: string) => {
    return emitAck<MessageSendAck>((ack) => {
      socket.emit(
        "message:send",
        {
          conversationId,
          type: MessageType.TEXT,
          text,
        },
        ack,
      );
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

    ownerToken = createTestAuth(owner).token;
    recipientToken = createTestAuth(recipient).token;
    outsiderToken = createTestAuth(outsider).token;

    const response = await request(app)
      .post(`${API_PREFIX}/messages/conversations`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        otherUserId: recipient._id.toString(),
      });

    if (response.status !== 201) {
      throw new Error("Failed to create test conversation.");
    }

    conversationId = response.body.data._id;

    ioServer = initializeSocket(httpServer);

    await new Promise<void>((resolve, reject) => {
      httpServer.once("error", reject);

      httpServer.listen(0, "127.0.0.1", () => {
        httpServer.off("error", reject);
        resolve();
      });
    });

    const address = httpServer.address() as AddressInfo;
    socketUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    try {
      for (const client of clients) {
        client.disconnect();
      }

      clients.length = 0;

      if (ioServer) {
        await new Promise<void>((resolve) => {
          ioServer.close(() => resolve());
        });
      }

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

  describe("Socket Authentication", () => {
    it("should connect with a valid access token", async () => {
      const socket = await connectSocket(ownerToken);

      expect(socket.connected).toBe(true);

      socket.disconnect();
    });

    it("should reject a connection without an access token", async () => {
      await expect(connectSocket()).rejects.toBeDefined();
    });

    it("should reject a connection with an invalid access token", async () => {
      await expect(connectSocket("invalid.access.token")).rejects.toBeDefined();
    });
  });

  describe("Conversation Rooms", () => {
    it("should allow a participant to join a conversation", async () => {
      const socket = await connectSocket(ownerToken);

      try {
        const response = await joinConversation(socket);

        expect(response.success).toBe(true);
      } finally {
        socket.disconnect();
      }
    });

    it("should allow a participant to leave a conversation", async () => {
      const socket = await connectSocket(ownerToken);

      try {
        const joinResponse = await joinConversation(socket);

        expect(joinResponse.success).toBe(true);

        const leaveResponse = await leaveConversation(socket);

        expect(leaveResponse.success).toBe(true);
      } finally {
        socket.disconnect();
      }
    });

    it("should reject a non-participant joining a conversation", async () => {
      const socket = await connectSocket(outsiderToken);

      try {
        const response = await joinConversation(socket);

        expect(response.success).toBe(false);
        expect(response.error).toBeDefined();
      } finally {
        socket.disconnect();
      }
    });

    it("should reject an invalid conversation ID", async () => {
      const socket = await connectSocket(ownerToken);

      try {
        const response = await joinConversation(socket, "invalid-conversation-id");

        expect(response.success).toBe(false);
      } finally {
        socket.disconnect();
      }
    });
  });

  describe("Real-time Message Delivery", () => {
    it("should send a message and deliver it to the recipient", async () => {
      const senderSocket = await connectSocket(ownerToken);
      const recipientSocket = await connectSocket(recipientToken);

      try {
        const senderJoin = await joinConversation(senderSocket);
        const recipientJoin = await joinConversation(recipientSocket);

        expect(senderJoin.success).toBe(true);
        expect(recipientJoin.success).toBe(true);

        const receivedMessage = new Promise<{
          message: SocketMessage;
        }>((resolve) => {
          recipientSocket.once("message:new", resolve);
        });

        const sendResponse = await sendMessage(
          senderSocket,
          "Hello from Socket.IO integration test.",
        );

        expect(sendResponse.success).toBe(true);
        expect(sendResponse.messageId).toBeDefined();

        const event = await receivedMessage;

        expect(event.message).toMatchObject({
          id: sendResponse.messageId,
          conversationId,
          senderId: owner._id.toString(),
          type: MessageType.TEXT,
          text: "Hello from Socket.IO integration test.",
          status: MessageStatus.SENT,
        });

        const savedMessage = await Message.findById(sendResponse.messageId);

        expect(savedMessage).not.toBeNull();
        expect(savedMessage?.text).toBe("Hello from Socket.IO integration test.");
      } finally {
        senderSocket.disconnect();
        recipientSocket.disconnect();
      }
    });

    it("should not deliver a message to a non-participant", async () => {
      const senderSocket = await connectSocket(ownerToken);
      const outsiderSocket = await connectSocket(outsiderToken);

      let outsiderReceivedMessage = false;

      try {
        await joinConversation(senderSocket);

        outsiderSocket.on("message:new", () => {
          outsiderReceivedMessage = true;
        });

        const response = await sendMessage(senderSocket, "Private conversation message.");

        expect(response.success).toBe(true);

        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(outsiderReceivedMessage).toBe(false);
      } finally {
        senderSocket.disconnect();
        outsiderSocket.disconnect();
      }
    });

    it("should reject sending a message from a non-participant", async () => {
      const socket = await connectSocket(outsiderToken);

      try {
        const response = await sendMessage(socket, "Unauthorized message.");

        expect(response.success).toBe(false);
        expect(response.error).toBeDefined();
      } finally {
        socket.disconnect();
      }
    });
  });

  describe("Real-time Message Status", () => {
    it("should notify the sender when the recipient marks a message as delivered", async () => {
      const senderSocket = await connectSocket(ownerToken);
      const recipientSocket = await connectSocket(recipientToken);

      try {
        await joinConversation(senderSocket);
        await joinConversation(recipientSocket);

        const sendResponse = await sendMessage(senderSocket, "Test delivered status.");

        expect(sendResponse.success).toBe(true);

        const statusEvent = new Promise<{
          messageId: string;
          status: MessageStatus;
        }>((resolve) => {
          senderSocket.once("message:status", resolve);
        });

        const deliveredResponse = await emitAck<SocketAck>((ack) => {
          recipientSocket.emit("message:delivered", { messageId: sendResponse.messageId! }, ack);
        });

        expect(deliveredResponse.success).toBe(true);

        const event = await statusEvent;

        expect(event).toEqual({
          messageId: sendResponse.messageId,
          status: MessageStatus.DELIVERED,
        });
      } finally {
        senderSocket.disconnect();
        recipientSocket.disconnect();
      }
    });

    it("should notify the sender when the recipient marks a message as read", async () => {
      const senderSocket = await connectSocket(ownerToken);
      const recipientSocket = await connectSocket(recipientToken);

      try {
        await joinConversation(senderSocket);
        await joinConversation(recipientSocket);

        const sendResponse = await sendMessage(senderSocket, "Test read status.");

        expect(sendResponse.success).toBe(true);

        const deliveredResponse = await emitAck<SocketAck>((ack) => {
          recipientSocket.emit("message:delivered", { messageId: sendResponse.messageId! }, ack);
        });

        expect(deliveredResponse.success).toBe(true);

        const statusEvent = new Promise<{
          messageId: string;
          status: MessageStatus;
        }>((resolve) => {
          senderSocket.once("message:status", resolve);
        });

        const readResponse = await emitAck<SocketAck>((ack) => {
          recipientSocket.emit("message:read", { messageId: sendResponse.messageId! }, ack);
        });

        expect(readResponse.success).toBe(true);

        const event = await statusEvent;

        expect(event).toEqual({
          messageId: sendResponse.messageId,
          status: MessageStatus.READ,
        });
      } finally {
        senderSocket.disconnect();
        recipientSocket.disconnect();
      }
    });
  });
});
