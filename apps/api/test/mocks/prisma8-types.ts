export interface QueryContext {
  ops: Array<{ method: string; args: unknown[] }>
  where: unknown[][]
  include: unknown[][]
  select: unknown[][]
  orderBy: unknown[][]
  limit: unknown[][]
  offset: unknown[][]
  distinct: unknown[][]
  groupBy: unknown[][]
  having: unknown[][]
}
