"use client"

import dynamic from "next/dynamic"

/**
 * Shared LiveKit room wrapper for the patient and doctor consultation screens.
 *
 * The LiveKit SDK is ~560 KB of JavaScript. Importing it statically made every
 * patient who opened an appointment page download the whole video stack, even
 * when they never joined the call. The room implementation therefore lives in
 * `consultation-room-inner.tsx` and is loaded on demand, so the SDK is only
 * fetched when the consultation actually starts.
 *
 * The inner module owns the dynamic LiveKit imports, the in-room waiting
 * indicator, and graceful degradation (NFR-REL-02): if the camera is
 * unavailable the call continues audio-only instead of dropping, and a
 * reconnecting transport is surfaced to the user.
 */
// The props live with the implementation; the type-only import keeps a single
// source of truth without creating a runtime cycle (it is erased at compile
// time, so the inner module never imports this wrapper back).
export type { ConsultationRoomProps } from "./consultation-room-inner"

const ConsultationRoomInner = dynamic(
  () => import("./consultation-room-inner"),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex h-full w-full items-center justify-center rounded-xl bg-muted/40"
        role="status"
        aria-live="polite"
      >
        <span className="text-sm text-muted-foreground">
          Preparing the consultation room…
        </span>
      </div>
    ),
  },
)

export function ConsultationRoom(
  props: import("./consultation-room-inner").ConsultationRoomProps,
) {
  return <ConsultationRoomInner {...props} />
}
