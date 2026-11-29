import { describe, expect, it } from "vitest"
import {
  composite,
  contrastRatio,
  parseOklch,
  type Rgb,
  readTokens,
  token,
} from "./helpers/contrast"

/**
 * Design-token contrast gate.
 *
 * The browser (axe) is the source of truth, but it only runs in the e2e
 * job. These assertions recompute the same WCAG ratios from the CSS
 * source, so a palette change that drops a token below AA fails the
 * unit suite immediately — on every machine, without a browser.
 *
 * AA for normal text is 4.5:1 (WCAG 2.1 SC 1.4.3).
 */
const AA = 4.5

type Pair = {
  label: string
  fg: (tokens: Record<string, string>) => Rgb
  bg: (tokens: Record<string, string>) => Rgb
}

const PAIRS: Pair[] = [
  {
    label: "primary text on the page background",
    fg: (t) => parseOklch(token(t, "primary")),
    bg: (t) => parseOklch(token(t, "background")),
  },
  {
    label: "primary text on the card background",
    fg: (t) => parseOklch(token(t, "primary")),
    bg: (t) => parseOklch(token(t, "card")),
  },
  {
    label: "primary text on the primary/10 badge tint",
    fg: (t) => parseOklch(token(t, "primary")),
    bg: (t) =>
      composite(
        parseOklch(token(t, "primary")),
        parseOklch(token(t, "background")),
        0.1,
      ),
  },
  {
    label: "primary text on the primary/8 badge tint",
    fg: (t) => parseOklch(token(t, "primary")),
    bg: (t) =>
      composite(
        parseOklch(token(t, "primary")),
        parseOklch(token(t, "background")),
        0.08,
      ),
  },
  {
    label: "primary text on the primary/15 badge tint",
    fg: (t) => parseOklch(token(t, "primary")),
    bg: (t) =>
      composite(
        parseOklch(token(t, "primary")),
        parseOklch(token(t, "background")),
        0.15,
      ),
  },
  {
    label: "primary-foreground text on a primary button",
    fg: (t) => parseOklch(token(t, "primary-foreground")),
    bg: (t) => parseOklch(token(t, "primary")),
  },
  {
    label: "muted-foreground text on the page background",
    fg: (t) => parseOklch(token(t, "muted-foreground")),
    bg: (t) => parseOklch(token(t, "background")),
  },
  {
    label: "muted-foreground text on the muted surface",
    fg: (t) => parseOklch(token(t, "muted-foreground")),
    bg: (t) => parseOklch(token(t, "muted")),
  },
  {
    label: "destructive text on the page background",
    fg: (t) => parseOklch(token(t, "destructive")),
    bg: (t) => parseOklch(token(t, "background")),
  },
  {
    label: "destructive alert body copy (90%) on the tinted alert",
    fg: (t) =>
      composite(
        parseOklch(token(t, "destructive")),
        parseOklch(token(t, "background")),
        0.9,
      ),
    bg: (t) =>
      composite(
        parseOklch(token(t, "destructive")),
        parseOklch(token(t, "background")),
        0.04,
      ),
  },
  {
    label: "foreground/80 body copy on the page background",
    fg: (t) =>
      composite(
        parseOklch(token(t, "foreground")),
        parseOklch(token(t, "background")),
        0.8,
      ),
    bg: (t) => parseOklch(token(t, "background")),
  },
  ...(["success", "info", "warning", "destructive"] as const).flatMap(
    (name): Pair[] => [
      {
        label: `${name} text on the page background`,
        fg: (t) => parseOklch(token(t, name)),
        bg: (t) => parseOklch(token(t, "background")),
      },
      {
        label: `${name} text on the ${name}/10 tint`,
        fg: (t) => parseOklch(token(t, name)),
        bg: (t) =>
          composite(
            parseOklch(token(t, name)),
            parseOklch(token(t, "background")),
            0.1,
          ),
      },
      {
        label: `${name} text on the ${name}/20 tint`,
        fg: (t) => parseOklch(token(t, name)),
        bg: (t) =>
          composite(
            parseOklch(token(t, name)),
            parseOklch(token(t, "background")),
            0.2,
          ),
      },
      {
        label: `${name}-foreground text on the solid ${name} background`,
        fg: (t) => parseOklch(token(t, `${name}-foreground`)),
        bg: (t) => parseOklch(token(t, name)),
      },
    ],
  ),
  {
    label: "foreground text on the page background",
    fg: (t) => parseOklch(token(t, "foreground")),
    bg: (t) => parseOklch(token(t, "background")),
  },
]

describe.each([
  ["light theme", ":root" as const],
  ["dark theme", ".dark" as const],
])("%s design tokens", (_name, selector) => {
  const tokens = readTokens(selector)

  it.each(PAIRS)("$label meets WCAG AA (>= 4.5:1)", (pair) => {
    const ratio = contrastRatio(pair.fg(tokens), pair.bg(tokens))
    expect(
      ratio,
      `${pair.label}: ${ratio.toFixed(2)}:1 (needs ${AA}:1)`,
    ).toBeGreaterThanOrEqual(AA)
  })
})
