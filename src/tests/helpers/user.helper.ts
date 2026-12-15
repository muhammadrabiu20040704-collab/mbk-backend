import { randomUUID } from "node:crypto";
import type { CountryCode } from "libphonenumber-js";
import { User } from "../../modules/users/user.model.js";
import type { IUser } from "../../modules/users/user.types.js";
import { AuthProvider, UserRole } from "../../modules/users/user.enums.js";

type TestUserOverrides = Partial<
  Pick<
    IUser,
    "fullName" | "username" | "country" | "phoneNumber" | "email" | "password" | "provider" | "role"
  >
>;

export async function createTestUser(overrides: TestUserOverrides = {}) {
  const uniqueId = randomUUID().replaceAll("-", "").slice(0, 12);

  const userData = {
    fullName: "MBK Test User",
    username: `test_user_${uniqueId}`,
    country: "NG" as CountryCode,
    phoneNumber: `+234${Date.now()}${uniqueId.slice(0, 4)}`,
    email: `test_${uniqueId}@mbk.test`,
    password: "TestPassword123!",
    provider: AuthProvider.LOCAL,
    role: UserRole.USER,

    ...overrides,
  };

  return User.create(userData);
}
