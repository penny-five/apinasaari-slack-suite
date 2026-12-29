import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const messageAnalysisProcessed = sqliteTable("message_analysis_processed", {
  messageKey: text("message_key").primaryKey(),
  channelId: text("channel_id").notNull(),
  messageTs: text("message_ts").notNull(),
  triggerUserId: text("trigger_user_id").notNull(),
  triggerReaction: text("trigger_reaction").notNull(),
  status: text("status", { enum: ["processing", "completed"] }).notNull(),
  createdAt: text("created_at").notNull(),
  completedAt: text("completed_at"),
});
