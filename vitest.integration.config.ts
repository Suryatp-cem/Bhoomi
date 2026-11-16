import { defineConfig } from "vitest/config";
import path from "path";

// Needs the dev server running on http://localhost:3000 and a migrated database.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["src/tests/auth-isolation.test.ts"], testTimeout: 20000 },
});
