// tsc does not copy declaration-only files (contract.d.ts) or JSON assets
// (contract.json) into dist. The compiled db.js requires contract.json next to
// it at runtime and consumers resolve the Contract/Models types from
// contract.d.ts, so mirror both into dist after every build.
import { cpSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const targetDir = resolve(root, "dist/src/prisma")
mkdirSync(targetDir, { recursive: true })
for (const file of ["contract.json", "contract.d.ts"]) {
  cpSync(resolve(root, "src/prisma", file), resolve(targetDir, file))
}
