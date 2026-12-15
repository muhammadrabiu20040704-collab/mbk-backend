import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";

const testDatabaseUri = process.env.MONGODB_TEST_URI;

describe("MongoDB Atlas Test Database", () => {
  beforeAll(async () => {
    if (!testDatabaseUri) {
      throw new Error("MONGODB_TEST_URI is missing");
    }

    await mongoose.connect(testDatabaseUri);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("should connect to MongoDB Atlas", () => {
    expect(mongoose.connection.readyState).toBe(1);
  });

  it("should use the mbk_test database", () => {
    expect(mongoose.connection.name).toBe("mbk_test");
  });
});
