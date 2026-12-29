import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const pollPolls = sqliteTable(
  "poll_polls",
  {
    id: text("id").primaryKey(),
    channelId: text("channel_id").notNull(),
    messageTs: text("message_ts"),
    creatorUserId: text("creator_user_id").notNull(),
    question: text("question").notNull(),
    optionsJson: text("options_json").notNull(),
    allowMultiple: integer("allow_multiple", { mode: "boolean" }).notNull().default(false),
    isAnonymous: integer("is_anonymous", { mode: "boolean" }).notNull().default(false),
    isClosed: integer("is_closed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    closedAt: text("closed_at"),
  },
  (table) => [index("idx_poll_polls_channel_created").on(table.channelId, table.createdAt)],
);

export const pollVotes = sqliteTable(
  "poll_votes",
  {
    pollId: text("poll_id").notNull(),
    userId: text("user_id").notNull(),
    optionIndex: integer("option_index").notNull(),
    votedAt: text("voted_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.pollId, table.userId, table.optionIndex] }),
    index("idx_poll_votes_poll").on(table.pollId),
  ],
);
