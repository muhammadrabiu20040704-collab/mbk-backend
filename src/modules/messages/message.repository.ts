import type { ClientSession, Types } from "mongoose";

import { Message } from "./message.model.js";
import type { IMessage, IMessageCursor } from "./message.types.js";
import { MessageStatus } from "./messages.enums.js";

export class MessageRepository {
  async create(
    data: Omit<IMessage, "_id" | "createdAt" | "updatedAt">,
    session?: ClientSession,
  ): Promise<IMessage> {
    if (session) {
      const [message] = await Message.create([data], { session });
      return message;
    }

    return Message.create(data);
  }

  async findById(messageId: Types.ObjectId, session?: ClientSession): Promise<IMessage | null> {
    return Message.findById(messageId)
      .session(session ?? null)
      .exec();
  }

  async findByConversation(
    conversationId: Types.ObjectId,
    limit: number,
    cursor?: IMessageCursor,
    session?: ClientSession,
  ): Promise<IMessage[]> {
    const query = {
      conversationId,
      ...(cursor && {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          {
            createdAt: cursor.createdAt,
            _id: { $lt: cursor.id },
          },
        ],
      }),
    };

    return Message.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .session(session ?? null)
      .exec();
  }

  async transitionStatus(
    messageId: Types.ObjectId,
    expectedStatus: MessageStatus,
    nextStatus: MessageStatus,
    session?: ClientSession,
  ): Promise<IMessage | null> {
    return Message.findOneAndUpdate(
      {
        _id: messageId,
        status: expectedStatus,
      },
      {
        $set: { status: nextStatus },
      },
      {
        returnDocument: "after",
        runValidators: true,
        session,
      },
    ).exec();
  }

  async delete(messageId: Types.ObjectId, session?: ClientSession): Promise<IMessage | null> {
    return Message.findByIdAndDelete(messageId)
      .session(session ?? null)
      .exec();
  }
}

export const messageRepository = new MessageRepository();
