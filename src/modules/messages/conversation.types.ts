import type { Types } from "mongoose";
import type { ConversationType } from "./messages.enums.js";

export interface IConversation {
  _id: Types.ObjectId;
  participants: Types.ObjectId[];
  participantKey: string;
  type: ConversationType;
  lastMessageId?: Types.ObjectId;
  lastMessageAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IConversationCursor {
  updatedAt: Date;
  id: Types.ObjectId;
}

export interface IPaginatedConversations {
  conversations: IConversation[];
  nextCursor?: string;
  hasNextPage: boolean;
}
