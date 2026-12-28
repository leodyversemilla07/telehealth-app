import { existsSync } from "node:fs"
import path from "node:path"
import swc from "unplugin-swc"
import { defineConfig } from "vitest/config"

const root = import.meta.dirname
const mock = (file: string) => path.resolve(root, "test/mocks", file)

type ApiTestConfigOptions = {
  include?: string[]
  exclude?: string[]
  mockDatabase?: boolean
  coverage?: boolean
}

export function createApiTestConfig({
  include = ["src/**/*.spec.ts"],
  exclude = [],
  mockDatabase = true,
  coverage = true,
}: ApiTestConfigOptions = {}) {
  const aliases = [
    { find: /^@thallesp\/nestjs-better-auth$/, replacement: mock("nestjs-better-auth.ts") },
    { find: /^@workspace\/shared$/, replacement: mock("workspace-shared.ts") },
    { find: /^isomorphic-dompurify$/, replacement: mock("isomorphic-dompurify.ts") },
    { find: /^@\/notifications\/notifications\.service$/, replacement: mock("notifications.service.ts") },
    { find: /^better-auth\/node$/, replacement: mock("better-auth-node.ts") },
    { find: /^@telehealth\/auth$/, replacement: mock("telehealth-auth.ts") },
    ...(mockDatabase
      ? [{ find: /^@telehealth\/db$/, replacement: mock("telehealth-db.ts") }]
      : []),
    { find: /^@aws-sdk\/client-s3$/, replacement: mock("aws-sdk-client-s3.ts") },
    {
      find: /^@prisma\/orm-framework\/contract\/is-plain-record$/,
      replacement: mock("is-plain-record.ts"),
    },
    {
      find: /^@workspace\/shared\/(.*)$/,
      replacement: path.resolve(root, "../../packages/shared/src/$1"),
    },
    { find: /^@\/(.*)$/, replacement: `${root}/src/$1` },
    { find: /^@test\/(.*)$/, replacement: `${root}/test/$1` },
  ]

  return defineConfig({
    resolve: { alias: aliases },
    plugins: [
      swc.vite({ module: { type: "es6" } }),
      {
        name: "resolve-typescript-source-js-extensions",
        enforce: "pre",
        async resolveId(source, importer, options) {
          if (!importer) return null
          const resolved = await this.resolve(source, importer, {
            ...options,
            skipSelf: true,
          })
          if (resolved && !resolved.external && resolved.id.endsWith(".js")) {
            const tsPath = resolved.id.replace(/\.js$/, ".ts")
            if (existsSync(tsPath)) return tsPath
          }
          return null
        },
      },
    ],
    test: {
      globals: true,
      environment: "node",
      include,
      exclude,
      testTimeout: 30_000,
      maxWorkers: 4,
      setupFiles: ["reflect-metadata"],
      coverage: coverage
        ? {
            provider: "v8",
            reportsDirectory: "../coverage",
            include: ["src/**/*.{ts,js}"],
            exclude: ["src/**/*.spec.ts", "src/trpc/generated/**"],
            thresholds: {
              branches: 60,
              functions: 55,
              lines: 62,
              statements: 60,
            },
          }
        : { enabled: false },
    },
  })
}

export default createApiTestConfig()
