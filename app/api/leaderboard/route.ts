import { asc, desc, eq, sql } from "drizzle-orm"
import { getDb } from "../../../lib/db"
import { leaderboardScores } from "../../../lib/db/schema"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const games = new Set(["chain", "mem", "tap"])
const allowedFields = new Set(["game", "playerId", "playerName", "score"])
const playerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const maxScore = 2_147_483_647

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  })
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin) return true

  try {
    const requestUrl = new URL(request.url)
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim()
    const host = forwardedHost || request.headers.get("host")
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase()
    const protocol = forwardedProtocol === "https" || forwardedProtocol === "http"
      ? forwardedProtocol
      : requestUrl.protocol.slice(0, -1)
    const expectedOrigins = new Set([requestUrl.origin])

    if (host) expectedOrigins.add(`${protocol}://${host}`)
    return expectedOrigins.has(new URL(origin).origin)
  } catch {
    return false
  }
}

function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL)
}

export async function GET(request: Request) {
  const game = new URL(request.url).searchParams.get("game")
  if (!game || !games.has(game)) {
    return json({ error: "invalid_game" }, 400)
  }

  if (!isDatabaseConfigured()) {
    return json({ error: "leaderboard_unavailable" }, 503)
  }

  try {
    const entries = await getDb()
      .select({
        playerName: leaderboardScores.playerName,
        score: leaderboardScores.score,
        updatedAt: leaderboardScores.updatedAt,
      })
      .from(leaderboardScores)
      .where(eq(leaderboardScores.game, game))
      .orderBy(desc(leaderboardScores.score), asc(leaderboardScores.updatedAt))
      .limit(10)

    return json({ entries })
  } catch {
    return json({ error: "leaderboard_unavailable" }, 503)
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return json({ error: "origin_not_allowed" }, 403)
  }

  const contentLength = Number(request.headers.get("content-length") || 0)
  if (contentLength > 2048) {
    return json({ error: "payload_too_large" }, 413)
  }

  let body: unknown
  try {
    const rawBody = await request.text()
    if (rawBody.length > 2048) {
      return json({ error: "payload_too_large" }, 413)
    }
    body = JSON.parse(rawBody)
  } catch {
    return json({ error: "invalid_json" }, 400)
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "invalid_payload" }, 400)
  }

  const record = body as Record<string, unknown>
  if (
    Object.keys(record).some((field) => !allowedFields.has(field)) ||
    Object.keys(record).length !== allowedFields.size
  ) {
    return json({ error: "invalid_fields" }, 400)
  }

  const game = record.game
  const playerId = record.playerId
  const rawName = record.playerName
  const score = record.score

  if (
    typeof game !== "string" ||
    !games.has(game) ||
    typeof playerId !== "string" ||
    !playerIdPattern.test(playerId) ||
    typeof rawName !== "string" ||
    typeof score !== "number" ||
    !Number.isSafeInteger(score) ||
    score < 0 ||
    score > maxScore
  ) {
    return json({ error: "invalid_score" }, 400)
  }

  const playerName = rawName.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim()
  const nameLength = Array.from(playerName).length
  if (nameLength < 1 || nameLength > 24) {
    return json({ error: "invalid_player_name" }, 400)
  }

  if (!isDatabaseConfigured()) {
    return json({ error: "leaderboard_unavailable" }, 503)
  }

  try {
    await getDb()
      .insert(leaderboardScores)
      .values({ game, playerId, playerName, score, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [leaderboardScores.game, leaderboardScores.playerId],
        set: {
          playerName,
          score: sql`GREATEST(${leaderboardScores.score}, excluded.score)`,
          updatedAt: new Date(),
        },
      })

    return json({ saved: true })
  } catch {
    return json({ error: "leaderboard_unavailable" }, 503)
  }
}
