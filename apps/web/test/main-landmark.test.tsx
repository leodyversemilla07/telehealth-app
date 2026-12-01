import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { render, screen } from "@testing-library/react"
import { SidebarInset } from "@workspace/ui/components/sidebar"
import { describe, expect, it } from "vitest"

const appDir = path.resolve(process.cwd(), "app")

/** The shell layouts: the sidebar inset is the page's <main>. */
const shellLayouts = ["admin", "doctor", "patient"]

/** Public pages that render their own <main>. */
const publicPages = [
  "page.tsx",
  "about/page.tsx",
  "doctors/page.tsx",
  "faq/page.tsx",
  "how-it-works/page.tsx",
  "privacy/page.tsx",
  "specialties/page.tsx",
  "terms/page.tsx",
]

function read(relativePath: string): string {
  return readFileSync(path.join(appDir, relativePath), "utf8")
}

function listPageFiles(dir: string): string[] {
  const entries = readdirSync(path.join(appDir, dir), { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.isFile() && entry.name === "page.tsx") {
      files.push(path.join(dir, entry.name))
    } else if (entry.isDirectory()) {
      files.push(...listPageFiles(path.join(dir, entry.name)))
    }
  }
  return files
}

describe("main landmark", () => {
  it("renders the sidebar inset as the main landmark", () => {
    render(
      <SidebarInset id="main-content">
        <p>content</p>
      </SidebarInset>,
    )

    const main = screen.getByRole("main")
    expect(main.tagName).toBe("MAIN")
    expect(main).toHaveAttribute("id", "main-content")
  })

  it("gives each shell layout exactly one main landmark", () => {
    for (const shell of shellLayouts) {
      const source = read(path.join(shell, "layout.tsx"))
      // The sidebar inset already is the <main>; a second one inside it
      // would nest two main landmarks on every page of the shell.
      expect(
        source.match(/<main\b/g) ?? [],
        `${shell} layout declares its own <main>`,
      ).toHaveLength(0)
      expect(source, `${shell} layout does not target the skip link`).toContain(
        '<SidebarInset id="main-content">',
      )
    }
  })

  it("gives the shell pages no second main landmark", () => {
    for (const shell of shellLayouts) {
      for (const page of listPageFiles(shell)) {
        const source = read(page)
        expect(
          source.match(/<main\b/g) ?? [],
          `${page} declares a second <main> inside the shell`,
        ).toHaveLength(0)
      }
    }
  })

  it("gives each public page exactly one main landmark", () => {
    for (const page of publicPages) {
      const source = read(page)
      expect(
        source.match(/<main\b/g) ?? [],
        `${page} does not declare exactly one <main>`,
      ).toHaveLength(1)
      expect(source, `${page} does not target the skip link`).toContain(
        'id="main-content"',
      )
    }
  })

  it("gives the auth layout exactly one main landmark", () => {
    const source = readFileSync(
      path.resolve(process.cwd(), "components/auth-layout.tsx"),
      "utf8",
    )
    // Both branches are mutually exclusive, so each one may declare a main.
    expect(source.match(/<main\b/g) ?? []).toHaveLength(2)
    expect(source.match(/id="main-content"/g) ?? []).toHaveLength(2)
  })
})
