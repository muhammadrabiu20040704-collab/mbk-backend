import { describe, expect, it } from "vitest";

describe("MBK Testing Environment", () => {
  it("should load Vitest successfully", () => {
    expect(true).toBe(true);
  });

  it("should use test environment", () => {
    expect(process.env.NODE_ENV).toBe("test");
  });

  it("should have test MongoDB URI", () => {
    expect(process.env.MONGODB_URI).toBeDefined();
  });
});
