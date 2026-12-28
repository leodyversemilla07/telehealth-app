import path from "node:path"
import react from "@vitejs/plugin-react"
import tsconfigPaths from "vite-tsconfig-paths"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    // The axe suite runs separately (vitest.a11y.config.mts): it renders
    // pages to scan them for WCAG violations, which would otherwise pull
    // whole route files into the unit-coverage denominator.
    exclude: ["e2e/**", "node_modules/**", "test/a11y.test.tsx"],
    // Page renders (e.g. book-appointment) import large component trees;
    // give parallel workers headroom so 1s testing-library waits don't trip.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: "./coverage",
      // Anti-regression gate, not aspirational: thresholds sit ~5pt under
      // today's numbers (75.9/64.9/72.7/76.8) so unrelated PRs can't dip
      // the suite. This clears API parity (60/55/62/60) on every metric;
      // the remaining depth is in the symptom-checker and booking pages.
      thresholds: {
        statements: 71,
        branches: 60,
        functions: 68,
        lines: 72,
      },
    },
  },
  resolve: {
    alias: {
      // Test shared source directly without requiring a prebuilt dist.
      "@workspace/shared": path.resolve(
        import.meta.dirname,
        "../../packages/shared/src",
      ),
    },
  },
})
