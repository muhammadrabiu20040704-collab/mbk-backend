import "dotenv/config";

process.env.NODE_ENV = "test";

if (!process.env.MONGODB_TEST_URI) {
  throw new Error("MONGODB_TEST_URI is required for testing");
}

// Force all test database connections to use the test database.
process.env.MONGODB_URI = process.env.MONGODB_TEST_URI;

process.env.JWT_SECRET ??= "mbk-integration-test-secret-key";

process.env.JWT_EXPIRES_IN ??= "7d";

process.env.CLIENT_URL ??= "http://localhost:5173";
