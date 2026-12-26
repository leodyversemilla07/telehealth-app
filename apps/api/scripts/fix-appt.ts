import "@telehealth/env/load"
import { closeDb, db } from "@telehealth/db"

async function main() {
  const apptId = process.argv[2] || "cmpqfsdvy0000boiehhifasym"

  const consultation = await db.orm.public.Consultation.where({
    appointmentId: apptId,
  }).first()
  console.log("Consultation exists:", !!consultation)

  if (consultation) {
    await db.orm.public.Prescription.where({
      consultationId: consultation.id,
    }).deleteAll()
    await db.orm.public.Consultation.where({
      id: consultation.id,
    }).deleteFirst()
    console.log("Deleted consultation record")
  }

  await db.orm.public.Appointment.where({ id: apptId }).updateFirst({
    status: "CONFIRMED",
    roomUrl: null,
  })
  console.log("Reset appointment to CONFIRMED")
}

main()
  .catch((err) => {
    console.error("Failed to reset appointment:", err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
