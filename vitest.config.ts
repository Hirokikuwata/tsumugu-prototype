import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "src/test/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["src/test/global-setup.ts"],
    env: {
      DATABASE_URL: "file:./test.db",
      LLM_PROVIDER: "",
      GEMINI_API_KEY: "",
      FAMILY_BRIDGE_ENABLED: "",
      // Most setup tests cover voice replication; match mode sets this itself.
      FAMILY_VOICE_MODE: "replicate",
      STORAGE_DIR: path.resolve(__dirname, "storage-test"),
    },
    fileParallelism: false,
  },
});
