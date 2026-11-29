import { readFileSync } from "node:fs"
import path from "node:path"

/**
 * WCAG 2.x contrast maths for the OKLCH design tokens.
 *
 * The browser (axe) is the source of truth, but it only runs in the e2e
 * job. These helpers let the unit suite assert the same ratios from the
 * CSS source, so a palette change that breaks AA fails fast everywhere.
 */

export type Rgb = [number, number, number]

/** OKLCH → sRGB (0..1 per channel). */
export function oklchToRgb(L: number, C: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3

  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return [r, g, bl].map((v) => {
    const c = Math.max(0, Math.min(1, v))
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  }) as Rgb
}

/** Parse `oklch(L C H)` (hue optional). */
export function parseOklch(value: string): Rgb {
  const match = value.match(
    /oklch\(\s*([\d.]+)(?:\s+([\d.]+))?(?:\s+([\d.]+))?\s*\)/,
  )
  if (!match) throw new Error(`Not an oklch() color: ${value}`)
  const [, l = "0", c = "0", h = "0"] = match
  return oklchToRgb(Number(l), Number(c), Number(h))
}

/** Relative luminance per WCAG 2.x. */
export function luminance(rgb: Rgb): number {
  const lin = rgb.map((v) => {
    const c = Math.max(0, Math.min(1, v))
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return (
    0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0)
  )
}

/** Contrast ratio between two colours (1 … 21). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a)
  const lb = luminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Alpha-composite a foreground over a background. */
export function composite(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return fg.map((c, i) => c * alpha + (bg[i] ?? 0) * (1 - alpha)) as Rgb
}

/**
 * Read the `--token` values of a theme block out of globals.css.
 *
 * `selector` is `:root` for the light theme and `.dark` for the dark one.
 */
export function readTokens(
  selector: ":root" | ".dark",
): Record<string, string> {
  const cssPath = path.resolve(
    __dirname,
    "../../../../packages/ui/src/styles/globals.css",
  )
  const css = readFileSync(cssPath, "utf8")
  const start = css.indexOf(`${selector} {`)
  if (start === -1) throw new Error(`Selector ${selector} not found in CSS`)
  const end = css.indexOf("}", start)
  const block = css.slice(start, end)

  const tokens: Record<string, string> = {}
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    const name = match[1]
    const value = match[2]
    if (name && value) tokens[name] = value.trim()
  }
  return tokens
}

/** Read a token, failing loudly when it is missing from the theme block. */
export function token(tokens: Record<string, string>, name: string): string {
  const value = tokens[name]
  if (!value) throw new Error(`Design token --${name} not found`)
  return value
}
