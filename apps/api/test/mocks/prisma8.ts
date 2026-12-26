/**
 * Prisma ORM 8 test doubles.
 *
 * Prisma 8 exposes a chainable query builder (`db.orm.public.Model.where(...)
 * .include(...).first()`) instead of the previous flat model methods
 * (`prisma.model.findFirst(...)`). Services now call the Prisma 8 surface, so
 * the API test suite needs a mock with the same fluent shape.
 *
 * Every model exposes:
 *  - chain methods (where/include/select/orderBy/limit/offset/distinct/with/
 *    cursor/groupBy/having) as jest.fn()s returning immutable builder views;
 *  - terminal methods (all/first/firstOrThrow/aggregate and the Prisma 8 write
 *    terminals) as jest.fn()s. The shared terminal mock receives the builder
 *    as `this`, so `terminal.mock.contexts[n].__ops` records the chain calls
 *    that led to it.
 *
 * Tests configure results on the model terminal directly, e.g.
 *   prisma.orm.public.User.first.mockResolvedValue({ id: "u1" })
 *   prisma.orm.public.Appointment.all.mockResolvedValue([apt])
 *   prisma.orm.public.Payment.updateFirst.mockResolvedValue(payment)
 *
 * Assertions can inspect the recorded chain via `queryContext`,
 * `queryWhere`, `queryOrderBy`, `queryInclude`, `querySelect`, etc.
 */
import type { QueryContext } from "./prisma8-types"

export type { QueryContext } from "./prisma8-types"

export interface QueryOp {
  method: string
  args: unknown[]
}

export interface QueryRecord {
  model: string
  terminal: string
  args: unknown[]
  ops: QueryOp[]
}

export type ModelMock = Record<string, jest.Mock> &
  Record<string, unknown> & {
    __name: string
    __queries: QueryRecord[]
    __ops: QueryOp[]
  }

export type Prisma8Mock = {
  orm: { public: Record<string, ModelMock> }
  raw: {
    sql: jest.Mock
  }
  sql: Record<string, unknown>
  query: jest.Mock
  execute: jest.Mock
  transaction: jest.Mock
  contract: Record<string, unknown>
  close: jest.Mock
  model: (name: string) => ModelMock
  reset: () => void
  __models: Record<string, ModelMock>
}

const CHAIN_METHODS = [
  "where",
  "include",
  "select",
  "orderBy",
  "limit",
  "offset",
  "distinct",
  "with",
  "cursor",
  "groupBy",
  "having",
] as const

const TERMINAL_METHODS = [
  "all",
  "first",
  "firstOrThrow",
  "aggregate",
  "create",
  "createAll",
  "createAndCount",
  "upsert",
  "updateFirst",
  "updateAll",
  "updateAndCount",
  "deleteFirst",
  "deleteAll",
  "deleteAndCount",
] as const

const TERMINAL_DEFAULTS: Record<string, () => unknown> = {
  all: () => [],
  first: () => null,
  firstOrThrow: () => null,
  aggregate: () => ({ count: 0 }),
  create: () => undefined,
  createAll: () => [],
  createAndCount: () => 0,
  upsert: () => undefined,
  updateFirst: () => null,
  updateAll: () => [],
  updateAndCount: () => 0,
  deleteFirst: () => null,
  deleteAll: () => [],
  deleteAndCount: () => 0,
}

export function createModelMock(name: string): ModelMock {
  const queries: QueryRecord[] = []
  const chainImpl: Record<string, jest.Mock> = {}
  const terminalImpl: Record<string, jest.Mock> = {}

  const makeBuilder = (ops: QueryOp[]): Record<string, unknown> => {
    const builder: Record<string, unknown> = {
      __name: name,
      __queries: queries,
      __ops: ops,
    }
    for (const method of CHAIN_METHODS) builder[method] = chainImpl[method]
    for (const method of TERMINAL_METHODS)
      builder[method] = terminalImpl[method]
    return builder
  }

  for (const method of CHAIN_METHODS) {
    chainImpl[method] = jest.fn(function (
      this: { __ops?: QueryOp[] },
      ...args: unknown[]
    ) {
      const previous = this?.__ops ?? []
      const nextOps = [...previous, { method, args }]

      // `.with(callback)` executes its callback immediately; the callback may
      // append additional filters via the builder it is handed.
      if (method === "with" && typeof args[0] === "function") {
        const builder = makeBuilder(nextOps)
        const returned = (args[0] as (q: unknown) => unknown)(builder)
        if (
          returned &&
          typeof returned === "object" &&
          Array.isArray((returned as { __ops?: unknown }).__ops)
        ) {
          return returned
        }
        return builder
      }

      return makeBuilder(nextOps)
    })
  }

  for (const method of TERMINAL_METHODS) {
    terminalImpl[method] = jest.fn(function (
      this: { __ops?: QueryOp[] },
      ...args: unknown[]
    ) {
      queries.push({
        model: name,
        terminal: method,
        args,
        ops: this?.__ops ?? [],
      })
      return TERMINAL_DEFAULTS[method]?.()
    })
  }

  const root = makeBuilder([]) as ModelMock
  root.__name = name
  root.__queries = queries
  root.__ops = []
  return root
}

export function createPrisma8Mock(): Prisma8Mock {
  const models: Record<string, ModelMock> = {}
  const getModel = (name: string) => {
    models[name] ??= createModelMock(name)
    return models[name]
  }

  const publicNamespace = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined
        return getModel(prop)
      },
    },
  ) as Record<string, ModelMock>

  const createSqlBuilder = (
    strings: TemplateStringsArray,
    values: unknown[],
  ) => {
    const state = {
      strings,
      values,
      rowSchema: undefined as unknown,
      mode: "row",
    }
    const builder = {
      returnsRow(schema: unknown) {
        state.rowSchema = schema
        state.mode = "row"
        return builder
      },
      returnsRows(schema: unknown) {
        state.rowSchema = schema
        state.mode = "rows"
        return builder
      },
      affectedCount() {
        state.mode = "count"
        return builder
      },
      build() {
        return { ...state }
      },
    }
    return builder
  }

  const rawSql = jest.fn(
    (strings: TemplateStringsArray, ...values: unknown[]) =>
      createSqlBuilder(strings, values),
  )

  const mock: Prisma8Mock = {
    orm: { public: publicNamespace },
    raw: { sql: rawSql },
    sql: {},
    query: jest.fn().mockResolvedValue([]),
    execute: jest.fn().mockResolvedValue(0),
    transaction: jest.fn(),
    contract: {},
    close: jest.fn().mockResolvedValue(undefined),
    model: getModel,
    reset() {
      mock.transaction.mockClear()
      mock.query.mockClear()
      mock.execute.mockClear()
      mock.close.mockClear()
      mock.raw.sql.mockClear()
      for (const model of Object.values(models)) {
        model.__queries.length = 0
        for (const method of [...CHAIN_METHODS, ...TERMINAL_METHODS]) {
          model[method]?.mockClear()
        }
      }
    },
    __models: models,
  }

  mock.transaction.mockImplementation(
    async (callback: (tx: Prisma8Mock) => unknown) => callback(mock),
  )

  return mock
}

/** Retrieve the chain-operation context of the Nth call to a terminal mock. */
export function queryContext(
  terminalMock: jest.Mock,
  callIndex = -1,
): QueryContext {
  const contexts = (terminalMock.mock.contexts ?? []) as Array<{
    __ops?: QueryOp[]
  }>
  const index = callIndex < 0 ? contexts.length + callIndex : callIndex
  const builder = contexts[index]
  const ops = builder?.__ops ?? []
  const find = (method: string) =>
    ops.filter((op) => op.method === method).map((op) => op.args)
  return {
    ops,
    where: find("where"),
    include: find("include"),
    select: find("select"),
    orderBy: find("orderBy"),
    limit: find("limit"),
    offset: find("offset"),
    distinct: find("distinct"),
    groupBy: find("groupBy"),
    having: find("having"),
  }
}

/** Return the query `where` predicates recorded for a terminal call. */
export function whereArgs(terminalMock: jest.Mock, callIndex = -1): unknown[] {
  return queryContext(terminalMock, callIndex).where.map((args) => args[0])
}

function setPath(path: string[], value: unknown): Record<string, unknown> {
  const root: Record<string, unknown> = {}
  let cursor = root
  for (let i = 0; i < path.length - 1; i++) {
    const segment = path[i]
    if (segment === undefined) continue
    const next: Record<string, unknown> = {}
    cursor[segment] = next
    cursor = next
  }
  const last = path[path.length - 1]
  if (last !== undefined) cursor[last] = value
  return root
}

function makeFieldProxy(path: string[]): unknown {
  const fieldOps: Record<string, (...args: unknown[]) => unknown> = {
    eq: (value) => setPath(path, value),
    neq: (value) => setPath(path, { neq: value }),
    gt: (value) => setPath(path, { gt: value }),
    gte: (value) => setPath(path, { gte: value }),
    lt: (value) => setPath(path, { lt: value }),
    lte: (value) => setPath(path, { lte: value }),
    in: (value) => setPath(path, { in: value }),
    notIn: (value) => setPath(path, { notIn: value }),
    like: (value) => setPath(path, { like: value }),
    ilike: (value) => setPath(path, { ilike: value }),
    contains: (value) => setPath(path, { contains: value }),
    startsWith: (value) => setPath(path, { startsWith: value }),
    endsWith: (value) => setPath(path, { endsWith: value }),
    isNull: () => setPath(path, { isNull: true }),
    isNotNull: () => setPath(path, { isNotNull: true }),
    asc: () => setPath(path, "asc"),
    desc: () => setPath(path, "desc"),
    some: (cb: unknown) => setPath(path, { some: evaluateWhere(cb) }),
    every: (cb: unknown) => setPath(path, { every: evaluateWhere(cb) }),
    none: (cb: unknown) => setPath(path, { none: evaluateWhere(cb) }),
    is: (cb: unknown) => setPath(path, { is: evaluateWhere(cb) }),
    isNot: (cb: unknown) => setPath(path, { isNot: evaluateWhere(cb) }),
  }

  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string" || prop === "then") return undefined
        if (prop in fieldOps) return fieldOps[prop]
        return makeFieldProxy([...path, prop])
      },
    },
  )
}

function normalizePredicate(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizePredicate)
  if (!value || typeof value !== "object") return value
  const record = value as Record<string, unknown>
  if (typeof record.__combinator === "string") {
    const combinator = record.__combinator
    if (combinator === "not") {
      return { NOT: normalizePredicate(record.condition) }
    }
    const key = combinator.toUpperCase()
    const conditions = Array.isArray(record.conditions)
      ? record.conditions.map(normalizePredicate)
      : []
    return { [key]: conditions }
  }
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(record)) {
    result[key] = normalizePredicate(entry)
  }
  return result
}

/**
 * Evaluate a Prisma 8 `where` callback (or pass through a shorthand object)
 * into a plain, comparable object.
 *
 *   evaluateWhere((u) => u.id.eq("u1")) // { id: "u1" }
 *   evaluateWhere({ role: "PATIENT" }) // { role: "PATIENT" }
 */
export function evaluateWhere(where: unknown): unknown {
  if (typeof where === "function") {
    return normalizePredicate(where(makeFieldProxy([])))
  }
  return normalizePredicate(where)
}

function mergePlain(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target }
  for (const [key, value] of Object.entries(source)) {
    const existing = result[key]
    if (
      existing &&
      typeof existing === "object" &&
      !Array.isArray(existing) &&
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      !(existing instanceof Date) &&
      !(value instanceof Date)
    ) {
      result[key] = mergePlain(
        existing as Record<string, unknown>,
        value as Record<string, unknown>,
      )
    } else {
      result[key] = value
    }
  }
  return result
}

/** Combined, evaluated `where` filters of a terminal call. */
export function queryWhere(
  terminalMock: jest.Mock,
  callIndex = -1,
): Record<string, unknown> {
  const filters = whereArgs(terminalMock, callIndex)
    .map(evaluateWhere)
    .filter(
      (value): value is Record<string, unknown> =>
        !!value && typeof value === "object" && !Array.isArray(value),
    )
  return filters.reduce(mergePlain, {})
}

/** Evaluate a `orderBy` callback into a plain object. */
export function evaluateOrderBy(orderBy: unknown): unknown {
  if (typeof orderBy === "function") {
    return normalizePredicate(orderBy(makeFieldProxy([])))
  }
  return orderBy
}

/** Combined, evaluated `orderBy` clauses of a terminal call. */
export function queryOrderBy(
  terminalMock: jest.Mock,
  callIndex = -1,
): Record<string, unknown> {
  const clauses = queryContext(terminalMock, callIndex)
    .orderBy.map((args) => evaluateOrderBy(args[0]))
    .filter(
      (value): value is Record<string, unknown> =>
        !!value && typeof value === "object" && !Array.isArray(value),
    )
  return clauses.reduce(mergePlain, {})
}

type SelectionBuilder = {
  select: (...fields: string[]) => SelectionBuilder
  include: (
    relation: string,
    cb?: (q: SelectionBuilder) => unknown,
  ) => SelectionBuilder
  __result: Record<string, unknown>
}

function makeSelectionBuilder(): SelectionBuilder {
  const state: Record<string, unknown> = {}
  const builder: SelectionBuilder = {
    select(...fields: string[]) {
      const previous = Array.isArray(state.select)
        ? (state.select as string[])
        : []
      state.select = [...previous, ...fields]
      return builder
    },
    include(relation: string, cb?: (q: SelectionBuilder) => unknown) {
      const include =
        (state.include as Record<string, unknown> | undefined) ?? {}
      include[relation] = cb ? evaluateSelection(cb) : true
      state.include = include
      return builder
    },
    __result: state,
  }
  return builder
}

/** Evaluate an `include`/`select` callback into a plain shape. */
export function evaluateSelection(selection: unknown): unknown {
  if (typeof selection !== "function") return selection
  const builder = makeSelectionBuilder()
  selection(builder)
  return builder.__result
}

/** Combined `include` spec of a terminal call, e.g. `{ patient: {...} }`. */
export function queryInclude(
  terminalMock: jest.Mock,
  callIndex = -1,
): Record<string, unknown> {
  const includes = queryContext(terminalMock, callIndex).include
  const result: Record<string, unknown> = {}
  for (const args of includes) {
    const relation = String(args[0])
    const cb = args[1]
    result[relation] = typeof cb === "function" ? evaluateSelection(cb) : true
  }
  return result
}

/** Flattened `select(...)` field names of a terminal call. */
export function querySelect(terminalMock: jest.Mock, callIndex = -1): string[] {
  const args = queryContext(terminalMock, callIndex).select
  return args.flatMap((entry) =>
    entry.filter((v): v is string => typeof v === "string"),
  )
}

/** Return the limit/offset of the latest of each chain call. */
export function queryLimit(terminalMock: jest.Mock, callIndex = -1): unknown {
  const calls = queryContext(terminalMock, callIndex).limit
  return calls.length ? calls[calls.length - 1]?.[0] : undefined
}

export function queryOffset(terminalMock: jest.Mock, callIndex = -1): unknown {
  const calls = queryContext(terminalMock, callIndex).offset
  return calls.length ? calls[calls.length - 1]?.[0] : undefined
}

/** Small numeric stand-in for Prisma's BigNumber (bignumber.js) export. */
export class BigNumber {
  private readonly value: number

  constructor(value: unknown = 0) {
    this.value = Number(value)
  }

  toNumber(): number {
    return this.value
  }

  toFixed(dp?: number): string {
    return this.value.toFixed(dp)
  }

  toString(): string {
    return String(this.value)
  }

  valueOf(): number {
    return this.value
  }

  toJSON(): string {
    return this.toString()
  }
}

export class SqlQueryError extends Error {
  static readonly ERROR_NAME = "SqlQueryError" as const
  readonly kind = "sql_query" as const
  readonly sqlState: string | undefined
  readonly constraint: string | undefined
  readonly table: string | undefined
  readonly column: string | undefined
  readonly detail: string | undefined

  constructor(
    message: string,
    options?: {
      cause?: Error
      sqlState?: string
      constraint?: string
      table?: string
      column?: string
      detail?: string
    },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined)
    this.name = "SqlQueryError"
    this.sqlState = options?.sqlState
    this.constraint = options?.constraint
    this.table = options?.table
    this.column = options?.column
    this.detail = options?.detail
  }

  static is(error: unknown): error is SqlQueryError {
    return error instanceof SqlQueryError
  }
}

export class SqlConnectionError extends Error {
  static readonly ERROR_NAME = "SqlConnectionError" as const
  readonly kind = "sql_connection" as const
  readonly transient: boolean | undefined
  readonly sqlState: string | undefined

  constructor(
    message: string,
    options?: { cause?: Error; transient?: boolean; sqlState?: string },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined)
    this.name = "SqlConnectionError"
    this.transient = options?.transient
    this.sqlState = options?.sqlState
  }

  static is(error: unknown): error is SqlConnectionError {
    return error instanceof SqlConnectionError
  }
}

export const all = () => ({ __combinator: "all" })
export const and = (...conditions: unknown[]) => ({
  __combinator: "and",
  conditions,
})
export const or = (...conditions: unknown[]) => ({
  __combinator: "or",
  conditions,
})
export const not = (condition: unknown) => ({
  __combinator: "not",
  condition,
})
export const optionalFilters = <T>(factory: T): T => factory
export const isStructuredError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false
  return "kind" in error
}

export const Role = {
  PATIENT: "PATIENT",
  DOCTOR: "DOCTOR",
  ADMIN: "ADMIN",
} as const
export type Role = (typeof Role)[keyof typeof Role]

export const Language = {
  FILIPINO: "FILIPINO",
  ENGLISH: "ENGLISH",
} as const
export type Language = (typeof Language)[keyof typeof Language]

export const AppointmentStatus = {
  BOOKED: "BOOKED",
  CONFIRMED: "CONFIRMED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const
export type AppointmentStatus =
  (typeof AppointmentStatus)[keyof typeof AppointmentStatus]

export const PaymentStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
  FAILED: "FAILED",
  REFUNDED: "REFUNDED",
  CANCELLED: "CANCELLED",
} as const
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus]

export const VisitType = {
  VIDEO: "VIDEO",
  PHONE: "PHONE",
  IN_PERSON: "IN_PERSON",
} as const
export type VisitType = (typeof VisitType)[keyof typeof VisitType]

export const NotificationType = {
  APPOINTMENT_REMINDER: "APPOINTMENT_REMINDER",
  APPOINTMENT_CONFIRMATION: "APPOINTMENT_CONFIRMATION",
  APPOINTMENT_CANCELLED: "APPOINTMENT_CANCELLED",
  NEW_MESSAGE: "NEW_MESSAGE",
  SCHEDULE_UPDATED: "SCHEDULE_UPDATED",
  SYSTEM: "SYSTEM",
} as const
export type NotificationType =
  (typeof NotificationType)[keyof typeof NotificationType]

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[]

export type Db = Prisma8Mock

export const DocumentType = {
  LAB_RESULT: "LAB_RESULT",
  PRESCRIPTION: "PRESCRIPTION",
  IMAGING: "IMAGING",
  OTHER: "OTHER",
} as const
export type DocumentType = (typeof DocumentType)[keyof typeof DocumentType]
