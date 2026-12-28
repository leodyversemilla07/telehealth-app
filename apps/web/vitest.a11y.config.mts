import path from "node:path"
import react from "@vitejs/plugin-react"
import tsconfigPaths from "vite-tsconfig-paths"
import { defineConfig } from "vitest/config"

/**
 * Accessibility suite (axe in jsdom).
 *
 * It runs as its own vitest project because it renders whole pages only to
 * scan them for WCAG violations. Counting those pages in the unit-coverage
 * denominator would punish the coverage gate for a compliance check that
 * deliberately exercises only the render path — the unit suite stays the
 * owner of "how much of this page is tested".
 */
export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["test/a11y.test.tsx"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  resolve: {
    alias: {
      // Match the unit suite's source resolution for the shared workspace.
      "@workspace/shared": path.resolve(
        import.meta.dirname,
        "../../packages/shared/src",
      ),
    },
  },
})
