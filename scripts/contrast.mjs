/**
 * WCAG contrast calculator for the OKLCH design tokens.
 *
 * Usage: node scripts/contrast.mjs
 * Prints the contrast ratio of every token pair the UI relies on, so the
 * palette can be tuned without a browser (axe checks the same numbers).
 */

// ── OKLCH → sRGB ────────────────────────────────────────────────────────────
function oklchToSrgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b

  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s

  return [r, g, bl].map((v) => {
    const clamped = Math.max(0, Math.min(1, v))
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055
  })
}

// ── sRGB → luminance ────────────────────────────────────────────────────────
function luminance([r, g, b]) {
  const lin = [r, g, b].map((v) => {
    const c = Math.max(0, Math.min(1, v))
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

function contrast(a, b) {
  const la = luminance(a)
  const lb = luminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Alpha-composite a foreground over a background. */
function over(fg, bg, alpha) {
  return fg.map((c, i) => c * alpha + bg[i] * (1 - alpha))
}

const hex = ([r, g, b]) =>
  `#${[r, g, b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`

const tokens = {
  light: {
    background: oklchToSrgb(1, 0, 0),
    foreground: oklchToSrgb(0.145, 0, 0),
    card: oklchToSrgb(1, 0, 0),
    primary: oklchToSrgb(0.55, 0.12, 210),
    "primary-foreground": oklchToSrgb(0.985, 0, 0),
    "muted-foreground": oklchToSrgb(0.556, 0, 0),
    destructive: oklchToSrgb(0.577, 0.245, 27.325),
    "primary-10": over(oklchToSrgb(0.55, 0.12, 210), oklchToSrgb(1, 0, 0), 0.1),
    "primary-08": over(
      oklchToSrgb(0.55, 0.12, 210),
      oklchToSrgb(1, 0, 0),
      0.08,
    ),
  },
  dark: {
    background: oklchToSrgb(0.145, 0, 0),
    foreground: oklchToSrgb(0.985, 0, 0),
    card: oklchToSrgb(0.205, 0, 0),
    primary: oklchToSrgb(0.73, 0.12, 195),
    "primary-foreground": oklchToSrgb(0.145, 0, 0),
    "muted-foreground": oklchToSrgb(0.708, 0, 0),
    destructive: oklchToSrgb(0.704, 0.191, 22.216),
  },
}

const pairs = [
  ["primary on background", "primary", "background"],
  ["primary on card", "primary", "card"],
  ["primary on primary/10", "primary", "primary-10"],
  ["primary on primary/08", "primary", "primary-08"],
  ["primary-foreground on primary", "primary-foreground", "primary"],
  ["muted-foreground on background", "muted-foreground", "background"],
  ["destructive on background", "destructive", "background"],
  ["foreground on background", "foreground", "background"],
]

for (const [scheme, map] of Object.entries(tokens)) {
  console.log(`\n=== ${scheme} ===`)
  for (const [label, fg, bg] of pairs) {
    if (!map[fg] || !map[bg]) continue
    const ratio = contrast(map[fg], map[bg])
    const verdict =
      ratio >= 7
        ? "AAA"
        : ratio >= 4.5
          ? "AA"
          : ratio >= 3
            ? "AA-large only"
            : "FAIL"
    console.log(
      `${label.padEnd(32)} ${ratio.toFixed(2).padStart(6)}  ${verdict.padEnd(14)} ${hex(map[fg])} on ${hex(map[bg])}`,
    )
  }
  // 80% foreground over background (text-foreground/80)
  if (map.background && map.foreground) {
    const alphaFg = over(map.foreground, map.background, 0.8)
    console.log(
      `${"foreground/80 on background".padEnd(32)} ${contrast(
        alphaFg,
        map.background,
      )
        .toFixed(2)
        .padStart(
          6,
        )}  ${"mixed".padEnd(14)} ${hex(alphaFg)} on ${hex(map.background)}`,
    )
  }
}
