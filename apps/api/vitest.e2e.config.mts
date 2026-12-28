import { createApiTestConfig } from "./vitest.config.mts"

export default createApiTestConfig({
  include: ["test/*.e2e-spec.ts"],
  exclude: ["test/db.e2e-spec.ts", "test/redis.e2e-spec.ts"],
  coverage: false,
})
