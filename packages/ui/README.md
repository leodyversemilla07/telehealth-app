# `@workspace/ui`

The shared design system for the web app: a component library built on **UI SDK** (`@ui-sdk/react` + `@ui-sdk/core`) + **Tailwind CSS v4** with OKLCH color tokens, using the shadcn "ui-sdk-nova" style (`components.json`).

## Highlights

- **44 shared primitives** — badge, button, card, dialog, accordion, calendar, date pickers, toast, sidebar, table, tabs, tooltip, spinners, and more (`packages/ui/src/components/`)
- Built on UI SDK primitives via `render` composition, styled with class-variance-authority (CVA) variants and the `cn()` helper (`clsx` + `tailwind-merge`)
- RSC-safe (`rsc: true` in `components.json`); small client-only hooks (`use-mobile`) live under `hooks/`
- Design tokens defined once in `@workspace/ui/globals.css`: base tokens (`--background`, `--foreground`, `--primary`, …), semantic status tokens (`--warning`, `--success`, `--info`, …), the chart palette (`--chart-1..5`), radius, and animations

## Exports

- `@workspace/ui/globals.css` — global styles (tokens, dark mode, animations)
- `@workspace/ui/components/*` — shared components
- `@workspace/ui/hooks/*` — hooks (`use-mobile`)
- `@workspace/ui/lib/*` — utilities (`cn`)

## Usage

```tsx
import { Badge } from "@workspace/ui/components/badge"
```

## Development

```bash
pnpm --filter @workspace/ui typecheck   # tsc --noEmit
pnpm --filter @workspace/ui lint
```

Note: `next-themes` is used by the web app for light/dark themes; the library itself is theme-agnostic.
