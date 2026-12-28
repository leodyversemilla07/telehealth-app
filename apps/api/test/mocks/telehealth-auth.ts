/**
 * Mock for @telehealth/auth (packages/auth) — used by full-AppModule e2e
 * specs (CRM-style: compile the real AppModule, drive it over HTTP).
 *
 * This Vitest stub mirrors the real contract: `createAuth(config)` returns an `auth`
 * object whose `api.getSession({ headers })` resolves the request session —
 * here a shared vi.fn so specs can seed sessions per request.
 */

export type MockUserSession = {
  user: {
    id: string
    role: string
    email?: string
    twoFactorEnabled?: boolean
  }
  session?: { id?: string }
}

export const mockGetSession = vi.fn<
  (options: { headers: Headers }) => Promise<MockUserSession | null>
>(() => Promise.resolve(null))

export const createAuth = vi.fn((config: object) => ({
  ...config,
  api: { getSession: mockGetSession },
}))

// Matches src/auth/auth.ts's `export const auth = createAuth({...})` shape,
// re-exported so callers can read the same mocked instance.
export const auth = { api: { getSession: mockGetSession } }
