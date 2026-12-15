import type { Types } from "mongoose";
import { Connection } from "../../modules/network/connections/connection.model.js";
import { ConnectionStatus } from "../../modules/network/connections/connection.enums.js";

export async function createTestConnection(
  firstUserId: Types.ObjectId,
  secondUserId: Types.ObjectId,
  status: ConnectionStatus = ConnectionStatus.ACCEPTED,
) {
  const participantKey = [firstUserId.toString(), secondUserId.toString()].sort().join(":");

  return Connection.create({
    requesterId: firstUserId,
    recipientId: secondUserId,
    participantKey,
    status,
  });
}
