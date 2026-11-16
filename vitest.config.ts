import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["src/tests/**/*.test.ts"],
    // auth-isolation talks to a running dev server, so it has its own command: npm run test:integration
    exclude: ["src/tests/auth-isolation.test.ts", "node_modules/**"],
  },
});
