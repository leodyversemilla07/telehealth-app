import { vi } from "vitest"

/**
 * Test helper for the tRPC client.
 *
 * The web app talks to the API through `@/lib/trpc/client`. Components that
 * were migrated from REST to tRPC are tested by mocking that module with a
 * tiny proxy that records every call and resolves the configured handlers.
 *
 * Usage:
 *   vi.mock("@/lib/trpc/client", async () => {
 *     const mod = await import("./helpers/trpc-mock")
 *     return {
 *       useTRPC: () => mod.useTRPC(),
 *       useTRPCClient: () => mod.useTRPCClient(),
 *     }
 *   })
 *
 *   setTrpcHandlers({ admin: { listUsers: { query: () => MOCK_USERS } } })
 *   ...
 *   expect(getTrpcCalls()).toContainEqual({
 *     path: "admin.banUser",
 *     type: "mutation",
 *     input: { id: "1", reason: "Abusive messages" },
 *   })
 */

export interface TrpcCall {
  path: string
  type: "query" | "mutation"
  input?: unknown
}

export interface TrpcProcedure {
  query?: (input: unknown) => unknown
  mutation?: (input: unknown) => unknown
}

export type TrpcHandlers = Record<string, Record<string, TrpcProcedure>>

const state = {
  handlers: {} as TrpcHandlers,
  calls: [] as TrpcCall[],
}

/** Replace the handlers and reset the recorded calls. */
export function setTrpcHandlers(handlers: TrpcHandlers) {
  state.handlers = handlers
  state.calls = []
}

/** Every query/mutation the component triggered, in order. */
export function getTrpcCalls(): TrpcCall[] {
  return state.calls
}

/** The last call recorded for a procedure path (e.g. "admin.banUser"). */
export function getLastTrpcCall(path: string): TrpcCall | undefined {
  return [...state.calls].reverse().find((call) => call.path === path)
}

function buildProxy() {
  const proxy: Record<string, Record<string, unknown>> = {}

  for (const [routerName, procedures] of Object.entries(state.handlers)) {
    const routerProxy: Record<string, unknown> = {}

    for (const [procedureName, procedure] of Object.entries(procedures)) {
      const entry: Record<string, unknown> = {}

      if (procedure.query) {
        // The input is captured when `queryOptions` is called — React Query
        // invokes the query function with its own context object.
        entry.queryOptions = (input?: unknown) => ({
          queryKey: [[routerName, procedureName], { input }],
          queryFn: async () => {
            state.calls.push({
              path: `${routerName}.${procedureName}`,
              type: "query",
              input,
            })
            return procedure.query?.(input)
          },
        })
        entry.queryKey = (input?: unknown) => [
          [routerName, procedureName],
          { input },
        ]
      }

      if (procedure.mutation) {
        entry.mutationOptions = () => ({
          mutationFn: async (input: unknown) => {
            state.calls.push({
              path: `${routerName}.${procedureName}`,
              type: "mutation",
              input,
            })
            return procedure.mutation?.(input)
          },
        })
      }

      routerProxy[procedureName] = entry
    }

    proxy[routerName] = routerProxy
  }

  return proxy
}

/** The mocked `useTRPC()` implementation. */
export function useTRPC() {
  return buildProxy() as never
}

/**
 * The mocked `useTRPCClient()` implementation — the vanilla (non-React
 * Query) client used by code paths that call procedures imperatively
 * (`trpcClient.doctors.myProfile.query()`).
 */
function buildVanillaProxy() {
  const proxy: Record<string, Record<string, unknown>> = {}

  for (const [routerName, procedures] of Object.entries(state.handlers)) {
    const routerProxy: Record<string, unknown> = {}

    for (const [procedureName, procedure] of Object.entries(procedures)) {
      const entry: Record<string, unknown> = {}

      if (procedure.query) {
        entry.query = async (input?: unknown) => {
          state.calls.push({
            path: `${routerName}.${procedureName}`,
            type: "query",
            input,
          })
          return procedure.query?.(input)
        }
      }

      if (procedure.mutation) {
        entry.mutate = async (input?: unknown) => {
          state.calls.push({
            path: `${routerName}.${procedureName}`,
            type: "mutation",
            input,
          })
          return procedure.mutation?.(input)
        }
      }

      routerProxy[procedureName] = entry
    }

    proxy[routerName] = routerProxy
  }

  return proxy
}

/** The mocked `useTRPCClient()` implementation. */
export function useTRPCClient() {
  return buildVanillaProxy() as never
}

/** Vitest helper: mock a module that rejects with the given error. */
export function trpcFailure(error: Error) {
  return () => Promise.reject(error)
}

export { vi }
