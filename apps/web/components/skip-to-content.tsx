/**
 * First focusable element on every page.
 *
 * WCAG 2.4.1 Bypass Blocks (Level A): a keyboard user must be able to
 * jump past the repeated navigation (sidebar, header, breadcrumbs) straight
 * to the page content. The link is visually hidden until it takes focus,
 * and points at the `main` landmark every layout and public page renders
 * with `id="main-content"`.
 */
export function SkipToContent() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
    >
      Skip to main content
    </a>
  )
}
