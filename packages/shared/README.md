# `@workspace/shared`

Zod schemas, inferred types, and utilities shared between the API and the web app.

## Schemas (Zod) + Types

| Module                             | Contents                                                         |
| ---------------------------------- | ---------------------------------------------------------------- |
| `schemas/appointment.schema.ts`    | Appointment input/result schemas                                 |
| `schemas/record.schema.ts`         | Medical records, consultation, and prescription schemas          |
| `schemas/recommendation.schema.ts` | AI recommendation schemas (symptom analysis, doctor suggestions) |
| `schemas/user.schema.ts`           | User profile schemas                                             |
| `types/appointment.ts`             | `Appointment` type (inferred from the appointment schema)        |
| `types/record.ts`                  | Record/prescription types                                        |
| `types/recommendation.ts`          | Recommendation types                                             |
| `types/user.ts`                    | User type                                                        |
| `types/api.ts`                     | Generic API result/pagination types                              |

The schemas are the single source of truth — tRPC contracts and REST DTOs derive from them where both surfaces exist.

## Utils

| Module                      | Description                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `utils/date-transformer.ts` | Serializes `Date` values inside tRPC payloads with a `$telehealth.date` tag so `Date` objects survive the wire; the tRPC client uses the same transformer |
| `utils/pht.util.ts`         | Philippine Standard Time (`Asia/Manila`, UTC+8) helpers: `toPHT`, `toPHTDate`, `toPHTTime`, `formatPHTFull`, `PHT_TZ`                                     |
| `utils/name.util.ts`        | Name formatting/parsing helpers                                                                                                                           |
| `utils/uuid.util.ts`        | UUID helpers                                                                                                                                              |

## Usage

```ts
import { toPHT, formatPHTFull, type Appointment } from "@workspace/shared"
```

Consumers: `apps/api` (tRPC/REST DTOs, services) and `apps/web` (forms, hooks, REST client, tRPC client).
