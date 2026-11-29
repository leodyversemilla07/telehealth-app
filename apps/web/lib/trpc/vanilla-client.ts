import { createTRPCClient, httpBatchLink } from "@trpc/client"
import { dateTransformer } from "@workspace/shared/utils/date-transformer"
import type { AppRouter } from "api/app-router"

/**
 * Vanilla tRPC client for browser code that runs outside React Query
 * (service-worker helpers, imperative utilities).
 *
 * The React components use the TanStack adapter in `lib/trpc/client.tsx`;
 * this client speaks the same protocol and hits the same same-origin
 * `/api/trpc` endpoint that Next.js proxies to the API.
 */

let client: ReturnType<typeof createTRPCClient<AppRouter>> | null = null

export function getTrpcClient() {
  if (!client) {
    client = createTRPCClient<AppRouter>({
      links: [
        httpBatchLink({ url: "/api/trpc", transformer: dateTransformer }),
      ],
    })
  }
  return client
}
