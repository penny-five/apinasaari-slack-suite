import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Core infrastructure table tracking scheduled job executions across all bots.
 *
 * Feature-specific tables (e.g. `gamepass_*`, `epic_*`, `poll_*`) should live in
 * their own module (`src/jobs/<bot>/schema.ts` or `src/commands/<cmd>/schema.ts`)
 * and be re-exported from this file so Drizzle generates migrations cleanly.
 */
export const jobRuns = sqliteTable(
  "job_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: text("job_id").notNull(),
    status: text("status", { enum: ["success", "error"] }).notNull(),
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at").notNull(),
    durationMs: integer("duration_ms").notNull(),
    itemsAnnounced: integer("items_announced").notNull().default(0),
    errorMessage: text("error_message"),
    alertSent: integer("alert_sent", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("idx_job_runs_job_started").on(table.jobId, table.startedAt)],
);

export type JobRunInsert = typeof jobRuns.$inferInsert;
export type JobRunRow = typeof jobRuns.$inferSelect;

export { pollPolls, pollVotes } from "../commands/poll/schema";
export { messageAnalysisProcessed } from "../events/message-analysis/schema";
export { epicSeenOffers } from "../jobs/epic/schema";
export { gamepassSeenGames } from "../jobs/gamepass/schema";
