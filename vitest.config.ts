import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",

    include: ["src/**/*.test.ts"],

    setupFiles: ["./src/tests/setup.ts"],

    clearMocks: true,
    restoreMocks: true,
    mockReset: true,

    testTimeout: 30000,
    hookTimeout: 180000,
  },
});
