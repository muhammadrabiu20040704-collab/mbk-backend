import mongoose, { Types, type ClientSession } from "mongoose";
import { AppError } from "@utils/app-error.js";
import { ConversationType, MessageStatus, MessageType } from "./messages.enums.js";
import { conversationRepository } from "./conversation.repository.js";
import { messageRepository } from "./message.repository.js";
import type {
  IConversation,
  IConversationCursor,
  IPaginatedConversations,
} from "./conversation.types.js";
import type { IMessage, IPaginatedMessages, IMessageCursor } from "./message.types.js";
import type { UploadedMedia } from "../../shared/media/media.types.js";

export class MessagesService {
  private buildParticipantKey(userIdA: Types.ObjectId, userIdB: Types.ObjectId): string {
    return [userIdA.toString(), userIdB.toString()].sort().join(":");
  }

  private ensureDifferentUsers(userIdA: Types.ObjectId, userIdB: Types.ObjectId): void {
    if (userIdA.equals(userIdB)) {
      throw new AppError("You cannot start a conversation with yourself.", 400);
    }
  }

  private ensureParticipant(
    conversationParticipants: Types.ObjectId[],
    userId: Types.ObjectId,
  ): void {
    const isParticipant = conversationParticipants.some((participantId) =>
      participantId.equals(userId),
    );

    if (!isParticipant) {
      throw new AppError("You are not a participant in this conversation.", 403);
    }
  }

  private validateUploadedMedia(
    media: UploadedMedia,
    expectedType: MessageType.IMAGE | MessageType.VIDEO,
  ): UploadedMedia {
    if (!media || typeof media !== "object") {
      throw new AppError("Valid media data is required.", 400);
    }

    if (
      typeof media.url !== "string" ||
      !media.url.trim() ||
      typeof media.publicId !== "string" ||
      !media.publicId.trim()
    ) {
      throw new AppError("Media URL and public ID are required.", 400);
    }

    let parsedUrl: URL;

    try {
      parsedUrl = new URL(media.url);
    } catch {
      throw new AppError("Invalid media URL.", 400);
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new AppError("Invalid media URL protocol.", 400);
    }

    if (media.resourceType !== expectedType) {
      throw new AppError("Media resource type does not match message type.", 400);
    }

    const optionalDimensions = [media.width, media.height];

    for (const dimension of optionalDimensions) {
      if (dimension !== undefined && (!Number.isSafeInteger(dimension) || dimension <= 0)) {
        throw new AppError("Media dimensions must be positive integers.", 400);
      }
    }

    if (media.bytes !== undefined && (!Number.isSafeInteger(media.bytes) || media.bytes <= 0)) {
      throw new AppError("Media size must be a positive integer.", 400);
    }

    if (media.format !== undefined && (typeof media.format !== "string" || !media.format.trim())) {
      throw new AppError("Invalid media format.", 400);
    }

    return {
      ...media,
      url: media.url.trim(),
      publicId: media.publicId.trim(),
      format: media.format?.trim(),
    };
  }

  private decodeMessageCursor(cursor: string): IMessageCursor {
    try {
      const decoded = Buffer.from(cursor, "base64url").toString("utf8");
      const parsed: unknown = JSON.parse(decoded);

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("createdAt" in parsed) ||
        !("id" in parsed) ||
        typeof parsed.createdAt !== "string" ||
        typeof parsed.id !== "string"
      ) {
        throw new Error("Invalid cursor structure");
      }

      const createdAt = new Date(parsed.createdAt);

      if (Number.isNaN(createdAt.getTime()) || !Types.ObjectId.isValid(parsed.id)) {
        throw new Error("Invalid cursor values");
      }

      return {
        createdAt,
        id: new Types.ObjectId(parsed.id),
      };
    } catch {
      throw new AppError("Invalid message cursor.", 400);
    }
  }

  private encodeMessageCursor(message: IMessage): string {
    if (!message.createdAt) {
      throw new AppError("Message creation time is missing.", 500);
    }

    const cursor = {
      createdAt: message.createdAt.toISOString(),
      id: message._id.toString(),
    };

    return Buffer.from(JSON.stringify(cursor)).toString("base64url");
  }

  private decodeConversationCursor(cursor: string): IConversationCursor {
    try {
      const decoded = Buffer.from(cursor, "base64url").toString("utf8");
      const parsed: unknown = JSON.parse(decoded);

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("updatedAt" in parsed) ||
        !("id" in parsed) ||
        typeof parsed.updatedAt !== "string" ||
        typeof parsed.id !== "string"
      ) {
        throw new Error("Invalid cursor structure");
      }

      const updatedAt = new Date(parsed.updatedAt);

      if (Number.isNaN(updatedAt.getTime()) || !Types.ObjectId.isValid(parsed.id)) {
        throw new Error("Invalid cursor values");
      }

      return {
        updatedAt,
        id: new Types.ObjectId(parsed.id),
      };
    } catch {
      throw new AppError("Invalid conversation cursor.", 400);
    }
  }

  private encodeConversationCursor(conversation: IConversation): string {
    if (!conversation.updatedAt) {
      throw new AppError("Conversation update time is missing.", 500);
    }

    const cursor = {
      updatedAt: conversation.updatedAt.toISOString(),
      id: conversation._id.toString(),
    };

    return Buffer.from(JSON.stringify(cursor)).toString("base64url");
  }

  async createDirectConversation(
    currentUserId: Types.ObjectId,
    otherUserId: Types.ObjectId,
  ): Promise<IConversation> {
    this.ensureDifferentUsers(currentUserId, otherUserId);

    const participantKey = this.buildParticipantKey(currentUserId, otherUserId);

    const existingConversation = await conversationRepository.findByParticipantKey(participantKey);

    if (existingConversation) {
      return existingConversation;
    }

    try {
      return await conversationRepository.create({
        participants: [currentUserId, otherUserId],
        participantKey,
        type: ConversationType.DIRECT,
      });
    } catch (error: unknown) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
        const conversation = await conversationRepository.findByParticipantKey(participantKey);

        if (conversation) {
          return conversation;
        }
      }

      throw error;
    }
  }

  async getConversation(
    conversationId: Types.ObjectId,
    currentUserId: Types.ObjectId,
  ): Promise<IConversation> {
    const conversation = await conversationRepository.findById(conversationId);

    if (!conversation) {
      throw new AppError("Conversation not found.", 404);
    }

    this.ensureParticipant(conversation.participants, currentUserId);

    return conversation;
  }

  async getUserConversations(
    currentUserId: Types.ObjectId,
    limit = 20,
    cursor?: string,
  ): Promise<IPaginatedConversations> {
    const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : 20;

    const conversationCursor = cursor ? this.decodeConversationCursor(cursor) : undefined;

    const conversations = await conversationRepository.findByUserIdPaginated(
      currentUserId,
      safeLimit + 1,
      conversationCursor,
    );

    const hasNextPage = conversations.length > safeLimit;

    const resultConversations = hasNextPage ? conversations.slice(0, safeLimit) : conversations;

    const lastConversation = resultConversations[resultConversations.length - 1];

    const nextCursor =
      hasNextPage && lastConversation ? this.encodeConversationCursor(lastConversation) : undefined;

    return {
      conversations: resultConversations,
      nextCursor,
      hasNextPage,
    };
  }

  async sendTextMessage(
    conversationId: Types.ObjectId,
    senderId: Types.ObjectId,
    text: string,
  ): Promise<IMessage> {
    const session = await mongoose.startSession();

    let createdMessage: IMessage | undefined;

    try {
      await session.withTransaction(async () => {
        const conversation = await conversationRepository.findById(conversationId, session);

        if (!conversation) {
          throw new AppError("Conversation not found.", 404);
        }

        this.ensureParticipant(conversation.participants, senderId);

        if (typeof text !== "string") {
          throw new AppError("Message text must be a string.", 400);
        }

        const trimmedText = text.trim();

        if (!trimmedText) {
          throw new AppError("Message text is required.", 400);
        }

        if (trimmedText.length > 2000) {
          throw new AppError("Message cannot exceed 2000 characters.", 400);
        }

        const message = await messageRepository.create(
          {
            conversationId,
            senderId,
            type: MessageType.TEXT,
            text: trimmedText,
            status: MessageStatus.SENT,
          },
          session,
        );

        await this.updateConversationLastMessage(conversationId, message, session);

        createdMessage = message;
      });

      if (!createdMessage) {
        throw new AppError("Failed to create message.", 500);
      }

      return createdMessage;
    } finally {
      await session.endSession();
    }
  }

  async sendMediaMessage(
    conversationId: Types.ObjectId,
    senderId: Types.ObjectId,
    type: MessageType.IMAGE | MessageType.VIDEO,
    media: UploadedMedia,
  ): Promise<IMessage> {
    const session = await mongoose.startSession();

    let createdMessage: IMessage | undefined;

    try {
      await session.withTransaction(async () => {
        const conversation = await conversationRepository.findById(conversationId, session);

        if (!conversation) {
          throw new AppError("Conversation not found.", 404);
        }

        this.ensureParticipant(conversation.participants, senderId);

        if (type !== MessageType.IMAGE && type !== MessageType.VIDEO) {
          throw new AppError("Invalid media message type.", 400);
        }

        const validatedMedia = this.validateUploadedMedia(media, type);
        const message = await messageRepository.create(
          {
            conversationId,
            senderId,
            type,
            media: validatedMedia,
            status: MessageStatus.SENT,
          },
          session,
        );

        await this.updateConversationLastMessage(conversationId, message, session);

        createdMessage = message;
      });

      if (!createdMessage) {
        throw new AppError("Failed to create media message.", 500);
      }

      return createdMessage;
    } finally {
      await session.endSession();
    }
  }

  async getMessages(
    conversationId: Types.ObjectId,
    currentUserId: Types.ObjectId,
    limit = 30,
    cursor?: string,
  ): Promise<IPaginatedMessages> {
    const conversation = await conversationRepository.findById(conversationId);

    if (!conversation) {
      throw new AppError("Conversation not found.", 404);
    }

    this.ensureParticipant(conversation.participants, currentUserId);

    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 30;

    const messageCursor = cursor ? this.decodeMessageCursor(cursor) : undefined;

    const messages = await messageRepository.findByConversation(
      conversationId,
      safeLimit + 1,
      messageCursor,
    );

    const hasNextPage = messages.length > safeLimit;
    const resultMessages = hasNextPage ? messages.slice(0, safeLimit) : messages;

    const lastMessage = resultMessages[resultMessages.length - 1];

    const nextCursor =
      hasNextPage && lastMessage ? this.encodeMessageCursor(lastMessage) : undefined;

    return {
      messages: resultMessages,
      nextCursor,
      hasNextPage,
    };
  }

  async markMessageAsDelivered(
    messageId: Types.ObjectId,
    currentUserId: Types.ObjectId,
  ): Promise<IMessage> {
    const message = await messageRepository.findById(messageId);

    if (!message) {
      throw new AppError("Message not found.", 404);
    }

    const conversation = await conversationRepository.findById(message.conversationId);

    if (!conversation) {
      throw new AppError("Conversation not found.", 404);
    }

    this.ensureParticipant(conversation.participants, currentUserId);

    if (message.senderId.equals(currentUserId)) {
      throw new AppError("The sender cannot mark their own message as delivered.", 400);
    }

    if (message.status === MessageStatus.READ) {
      return message;
    }

    if (message.status !== MessageStatus.SENT) {
      throw new AppError("Invalid message status transition.", 400);
    }

    const updatedMessage = await messageRepository.transitionStatus(
      messageId,
      MessageStatus.SENT,
      MessageStatus.DELIVERED,
    );

    if (!updatedMessage) {
      const currentMessage = await messageRepository.findById(messageId);

      if (!currentMessage) {
        throw new AppError("Message not found.", 404);
      }

      if (
        currentMessage.status === MessageStatus.DELIVERED ||
        currentMessage.status === MessageStatus.READ
      ) {
        return currentMessage;
      }

      throw new AppError("Failed to update message status.", 500);
    }

    return updatedMessage;
  }

  async markMessageAsRead(
    messageId: Types.ObjectId,
    currentUserId: Types.ObjectId,
  ): Promise<IMessage> {
    const message = await messageRepository.findById(messageId);

    if (!message) {
      throw new AppError("Message not found.", 404);
    }

    const conversation = await conversationRepository.findById(message.conversationId);

    if (!conversation) {
      throw new AppError("Conversation not found.", 404);
    }

    this.ensureParticipant(conversation.participants, currentUserId);

    if (message.senderId.equals(currentUserId)) {
      throw new AppError("The sender cannot mark their own message as read.", 400);
    }

    if (message.status === MessageStatus.READ) {
      return message;
    }

    if (message.status !== MessageStatus.DELIVERED) {
      throw new AppError("Message must be delivered before it can be marked as read.", 400);
    }

    const updatedMessage = await messageRepository.transitionStatus(
      messageId,
      MessageStatus.DELIVERED,
      MessageStatus.READ,
    );

    if (!updatedMessage) {
      const currentMessage = await messageRepository.findById(messageId);

      if (!currentMessage) {
        throw new AppError("Message not found.", 404);
      }

      if (currentMessage.status === MessageStatus.READ) {
        return currentMessage;
      }

      throw new AppError("Failed to update message status.", 500);
    }

    return updatedMessage;
  }

  async deleteMessage(messageId: Types.ObjectId, currentUserId: Types.ObjectId): Promise<IMessage> {
    const session = await mongoose.startSession();

    let deletedMessage: IMessage | null = null;

    try {
      await session.withTransaction(async () => {
        const message = await messageRepository.findById(messageId, session);

        if (!message) {
          throw new AppError("Message not found.", 404);
        }

        const conversation = await conversationRepository.findById(message.conversationId, session);

        if (!conversation) {
          throw new AppError("Conversation not found.", 404);
        }

        this.ensureParticipant(conversation.participants, currentUserId);

        if (!message.senderId.equals(currentUserId)) {
          throw new AppError("You can only delete your own messages.", 403);
        }

        const deleted = await messageRepository.delete(messageId, session);

        if (!deleted) {
          throw new AppError("Failed to delete message.", 500);
        }

        if (conversation.lastMessageId?.equals(message._id)) {
          const remainingMessages = await messageRepository.findByConversation(
            message.conversationId,
            1,
            undefined,
            session,
          );

          const latestMessage = remainingMessages[0];

          if (latestMessage && !latestMessage.createdAt) {
            throw new AppError("Message creation time is missing.", 500);
          }

          const updatedConversation = await conversationRepository.replaceLastMessageIfCurrent(
            message.conversationId,
            message._id,
            latestMessage
              ? {
                  id: latestMessage._id,
                  createdAt: latestMessage.createdAt!,
                }
              : undefined,
            session,
          );

          if (!updatedConversation) {
            throw new AppError("Failed to update conversation after deleting message.", 500);
          }
        }

        deletedMessage = deleted;
      });

      if (!deletedMessage) {
        throw new AppError("Failed to delete message.", 500);
      }

      return deletedMessage;
    } finally {
      await session.endSession();
    }
  }

  private async updateConversationLastMessage(
    conversationId: Types.ObjectId,
    message: IMessage,
    session: mongoose.ClientSession,
  ): Promise<void> {
    if (!message.createdAt) {
      throw new AppError("Message creation time is missing.", 500);
    }

    const updatedConversation = await conversationRepository.updateLastMessage(
      conversationId,
      message._id,
      message.createdAt,
      session,
    );

    if (updatedConversation) {
      return;
    }

    const currentConversation = await conversationRepository.findById(conversationId, session);

    if (!currentConversation) {
      throw new AppError("Conversation not found.", 404);
    }

    const currentLastMessageAt = currentConversation.lastMessageAt;
    const currentLastMessageId = currentConversation.lastMessageId;

    const currentIsNewer =
      currentLastMessageAt !== undefined &&
      currentLastMessageId !== undefined &&
      (currentLastMessageAt.getTime() > message.createdAt.getTime() ||
        (currentLastMessageAt.getTime() === message.createdAt.getTime() &&
          currentLastMessageId.toString() >= message._id.toString()));

    if (currentIsNewer) {
      return;
    }

    throw new AppError("Failed to update conversation.", 500);
  }
}

export const messagesService = new MessagesService();
