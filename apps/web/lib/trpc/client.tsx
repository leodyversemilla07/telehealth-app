"use client"

import { type QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"
import { createTRPCClient, httpBatchLink, type TRPCClient } from "@trpc/client"
import {
  createTRPCContext,
  type TRPCOptionsProxy,
} from "@trpc/tanstack-react-query"
import { dateTransformer } from "@workspace/shared/utils/date-transformer"
import type { AppRouter } from "api/app-router"
import type { FC, ReactNode } from "react"
import { useState } from "react"
import { getQueryClient } from "@/lib/get-query-client"

/**
 * tRPC client plumbing for the browser — mirrors the reference crm repo.
 *
 * The client talks to the same-origin `/api/trpc` URL, which Next.js rewrites
 * proxy to the NestJS API (see next.config.mjs). Requests carry the session
 * cookie automatically (same-origin, credentials default).
 */

const {
  TRPCProvider: ContextProvider,
  useTRPC: useTRPCContext,
  useTRPCClient,
} = createTRPCContext<AppRouter>()

const TRPCProvider: FC<{
  children: ReactNode
  queryClient: QueryClient
  trpcClient: TRPCClient<AppRouter>
  keyPrefix?: never
}> = ContextProvider

export const useTRPC: () => TRPCOptionsProxy<AppRouter> = useTRPCContext

export { useTRPCClient }

export function TRPCReactProvider({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient()
  const [trpcClient] = useState(() =>
    createTRPCClient<AppRouter>({
      links: [
        httpBatchLink({ url: "/api/trpc", transformer: dateTransformer }),
      ],
    }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
        {process.env.NODE_ENV !== "production" ? (
          <ReactQueryDevtools initialIsOpen={false} />
        ) : null}
      </TRPCProvider>
    </QueryClientProvider>
  )
}
