import type { IUser } from "../../modules/users/user.types.js";
import { jwtService } from "../../shared/jwt/jwt.service.js";

export function createTestAuth(user: IUser) {
  const token = jwtService.generateAccessToken({
    sub: user._id.toString(),
    username: user.username,
  });
  return {
    userId: user._id.toString(),
    token,
    authorization: `Bearer ${token}`,
  };
}
