import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

export const leaderboardScores = pgTable("leaderboard_scores", {
  game: text("game").notNull(),
  playerId: text("player_id").notNull(),
  playerName: text("player_name").notNull(),
  score: integer("score").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
})
