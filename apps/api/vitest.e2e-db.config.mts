import { createApiTestConfig } from "./vitest.config.mts"

export default createApiTestConfig({
  include: ["test/{db,redis}.e2e-spec.ts"],
  mockDatabase: false,
  coverage: false,
})
