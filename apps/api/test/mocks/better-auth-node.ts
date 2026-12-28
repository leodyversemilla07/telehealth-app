/**
 * Test stub for `better-auth/node`. TrpcContext only calls `fromNodeHeaders`
 * inside its per-request `create()` (session resolution), so a small stub is
 * sufficient for tests that instantiate the tRPC module graph.
 */
export const fromNodeHeaders = vi.fn(() => new Headers())

export const toNodeHandler = null

export const toNodeMiddleware = null
