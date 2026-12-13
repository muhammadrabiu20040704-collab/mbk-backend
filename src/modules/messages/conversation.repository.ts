import type { ClientSession, Types } from "mongoose";

import { Conversation } from "./conversation.model.js";
import type { IConversation, IConversationCursor } from "./conversation.types.js";

export class ConversationRepository {
  async findByParticipantKey(
    participantKey: string,
    session?: ClientSession,
  ): Promise<IConversation | null> {
    return Conversation.findOne({ participantKey })
      .session(session ?? null)
      .exec();
  }

  async findById(
    conversationId: Types.ObjectId,
    session?: ClientSession,
  ): Promise<IConversation | null> {
    return Conversation.findById(conversationId)
      .session(session ?? null)
      .exec();
  }

  async findByUserId(userId: Types.ObjectId): Promise<IConversation[]> {
    return Conversation.find({ participants: userId }).sort({ updatedAt: -1, _id: -1 }).exec();
  }

  async findByUserIdPaginated(
    userId: Types.ObjectId,
    limit: number,
    cursor?: IConversationCursor,
    session?: ClientSession,
  ): Promise<IConversation[]> {
    const query: Record<string, unknown> = {
      participants: userId,
    };

    if (cursor) {
      query.$or = [
        { updatedAt: { $lt: cursor.updatedAt } },
        {
          updatedAt: cursor.updatedAt,
          _id: { $lt: cursor.id },
        },
      ];
    }

    return Conversation.find(query)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
      .session(session ?? null)
      .exec();
  }

  async create(
    data: Pick<IConversation, "participants" | "participantKey" | "type">,
    session?: ClientSession,
  ): Promise<IConversation> {
    if (session) {
      const [conversation] = await Conversation.create([data], { session });
      return conversation;
    }

    return Conversation.create(data);
  }

  async updateLastMessage(
    conversationId: Types.ObjectId,
    lastMessageId: Types.ObjectId,
    lastMessageAt: Date,
    session?: ClientSession,
  ): Promise<IConversation | null> {
    return Conversation.findOneAndUpdate(
      {
        _id: conversationId,
        $or: [
          { lastMessageAt: { $exists: false } },
          { lastMessageAt: { $lt: lastMessageAt } },
          {
            lastMessageAt,
            lastMessageId: { $lt: lastMessageId },
          },
        ],
      },
      {
        $set: {
          lastMessageId,
          lastMessageAt,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
        session,
      },
    ).exec();
  }

  async replaceLastMessageIfCurrent(
    conversationId: Types.ObjectId,
    expectedLastMessageId: Types.ObjectId,
    nextMessage?: {
      id: Types.ObjectId;
      createdAt: Date;
    },
    session?: ClientSession,
  ): Promise<IConversation | null> {
    const update = nextMessage
      ? {
          $set: {
            lastMessageId: nextMessage.id,
            lastMessageAt: nextMessage.createdAt,
          },
        }
      : {
          $unset: {
            lastMessageId: 1,
            lastMessageAt: 1,
          },
        };

    return Conversation.findOneAndUpdate(
      {
        _id: conversationId,
        lastMessageId: expectedLastMessageId,
      },
      update,
      {
        returnDocument: "after",
        runValidators: true,
        session,
      },
    ).exec();
  }
}

export const conversationRepository = new ConversationRepository();
