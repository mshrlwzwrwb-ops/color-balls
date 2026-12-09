import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import * as schema from "./schema"

function createDb() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured")
  }

  const pool = new Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  })

  return drizzle(pool, { schema })
}

const globalForDb = globalThis as unknown as {
  colorBallsDb?: ReturnType<typeof createDb>
}

export function getDb() {
  if (!globalForDb.colorBallsDb) {
    globalForDb.colorBallsDb = createDb()
  }

  return globalForDb.colorBallsDb
}
