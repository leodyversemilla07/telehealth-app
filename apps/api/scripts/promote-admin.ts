import "@telehealth/env/load"
import { closeDb, db } from "@telehealth/db"

async function run() {
  const email = process.argv[2] || "admin@test.com"
  console.log(`Promoting ${email} to ADMIN ...`)

  const user = await db.orm.public.User.where({ email }).updateFirst({
    role: "ADMIN",
  })
  if (!user) {
    throw new Error(`User not found: ${email}`)
  }

  console.log(`Successfully updated role to ADMIN for: ${user.email}`)
}

run()
  .catch((err) => {
    console.error("Failed to promote user:", err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
