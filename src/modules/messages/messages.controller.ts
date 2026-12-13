import type { Request, Response } from "express";
import { Types } from "mongoose";
import { AppError } from "@utils/app-error.js";
import { messagesService } from "./messages.service.js";
import { MessageType } from "./messages.enums.js";

export class MessagesController {
  /**
   * Strict ObjectId validation.
   * Accepts only canonical 24-character hexadecimal strings.
   */
  private parseObjectId(value: unknown, errorMessage: string, statusCode = 400): Types.ObjectId {
    if (typeof value !== "string" || !/^[0-9a-fA-F]{24}$/.test(value)) {
      throw new AppError(errorMessage, statusCode);
    }

    return new Types.ObjectId(value);
  }

  /**
   * Validates authenticated user and returns ObjectId.
   */
  private getCurrentUserId(req: Request): Types.ObjectId {
    if (!req.user) {
      throw new AppError("Authentication required.", 401);
    }

    return this.parseObjectId(req.user.sub, "Invalid authenticated user ID.", 401);
  }

  /**
   * Ensures request body is a valid object.
   */
  private getRequestBody(req: Request): Record<string, unknown> {
    const body: unknown = req.body;

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new AppError("Request body must be a valid object.", 400);
    }

    return body as Record<string, unknown>;
  }

  /**
   * Validates optional query string parameters.
   */
  private getOptionalQueryString(value: unknown, fieldName: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (typeof value !== "string" || value.length === 0) {
      throw new AppError(`Invalid ${fieldName}.`, 400);
    }

    return value;
  }

  /**
   * Validates pagination limit.
   */
  private getPaginationLimit(value: unknown, defaultLimit: number): number {
    if (value === undefined) {
      return defaultLimit;
    }

    if (typeof value !== "string" || !/^[0-9]+$/.test(value)) {
      throw new AppError("Invalid pagination limit.", 400);
    }

    const limit = Number(value);

    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      throw new AppError("Limit must be between 1 and 50.", 400);
    }

    return limit;
  }

  async createConversation(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);
    const body = this.getRequestBody(req);

    const otherUserId = this.parseObjectId(body.otherUserId, "Valid other user ID is required.");

    const conversation = await messagesService.createDirectConversation(currentUserId, otherUserId);

    return res.status(201).json({
      success: true,
      message: "Conversation created successfully.",
      data: conversation,
    });
  }

  async getConversations(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const limit = this.getPaginationLimit(req.query.limit, 20);

    const cursor = this.getOptionalQueryString(req.query.cursor, "conversation cursor");

    const result = await messagesService.getUserConversations(currentUserId, limit, cursor);

    return res.status(200).json({
      success: true,
      message: "Conversations retrieved successfully.",
      data: result,
    });
  }

  async getConversation(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const conversationId = this.parseObjectId(
      req.params.conversationId,
      "Invalid conversation ID.",
    );

    const conversation = await messagesService.getConversation(conversationId, currentUserId);

    return res.status(200).json({
      success: true,
      message: "Conversation retrieved successfully.",
      data: conversation,
    });
  }

  async sendMessage(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const conversationId = this.parseObjectId(
      req.params.conversationId,
      "Invalid conversation ID.",
    );

    const body = this.getRequestBody(req);

    if (body.type !== MessageType.TEXT) {
      throw new AppError("Only text messages are supported by this request.", 400);
    }

    if (typeof body.text !== "string") {
      throw new AppError("Message text must be a string.", 400);
    }

    const message = await messagesService.sendTextMessage(conversationId, currentUserId, body.text);

    return res.status(201).json({
      success: true,
      message: "Message sent successfully.",
      data: message,
    });
  }

  async getMessages(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const conversationId = this.parseObjectId(
      req.params.conversationId,
      "Invalid conversation ID.",
    );

    const limit = this.getPaginationLimit(req.query.limit, 30);

    const cursor = this.getOptionalQueryString(req.query.cursor, "message cursor");

    const result = await messagesService.getMessages(conversationId, currentUserId, limit, cursor);

    return res.status(200).json({
      success: true,
      message: "Messages retrieved successfully.",
      data: result,
    });
  }

  async markMessageAsRead(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const messageId = this.parseObjectId(req.params.messageId, "Invalid message ID.");

    const message = await messagesService.markMessageAsRead(messageId, currentUserId);

    return res.status(200).json({
      success: true,
      message: "Message marked as read.",
      data: message,
    });
  }

  async markMessageAsDelivered(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const messageId = this.parseObjectId(req.params.messageId, "Invalid message ID.");

    const message = await messagesService.markMessageAsDelivered(messageId, currentUserId);

    return res.status(200).json({
      success: true,
      message: "Message marked as delivered.",
      data: message,
    });
  }

  async deleteMessage(req: Request, res: Response): Promise<Response> {
    const currentUserId = this.getCurrentUserId(req);

    const messageId = this.parseObjectId(req.params.messageId, "Invalid message ID.");

    const message = await messagesService.deleteMessage(messageId, currentUserId);

    return res.status(200).json({
      success: true,
      message: "Message deleted successfully.",
      data: message,
    });
  }
}

export const messagesController = new MessagesController();
