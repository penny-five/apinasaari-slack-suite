import { eq } from "drizzle-orm";
import type { Database } from "../../db/client";
import { messageAnalysisProcessed } from "./schema";

interface ClaimMessageAnalysisInput {
  readonly channelId: string;
  readonly messageTs: string;
  readonly triggerUserId: string;
  readonly triggerReaction: string;
  readonly createdAt: string;
}

export class MessageAnalysisStore {
  private readonly db: Database;

  public constructor(db: Database) {
    this.db = db;
  }

  public static buildMessageKey(channelId: string, messageTs: string): string {
    return `${channelId}:${messageTs}`;
  }

  public async tryClaim(input: ClaimMessageAnalysisInput): Promise<boolean> {
    const messageKey = MessageAnalysisStore.buildMessageKey(input.channelId, input.messageTs);
    const inserted = await this.db
      .insert(messageAnalysisProcessed)
      .values({
        messageKey,
        channelId: input.channelId,
        messageTs: input.messageTs,
        triggerUserId: input.triggerUserId,
        triggerReaction: input.triggerReaction,
        status: "processing",
        createdAt: input.createdAt,
        completedAt: null,
      })
      .onConflictDoNothing({ target: messageAnalysisProcessed.messageKey })
      .returning({ messageKey: messageAnalysisProcessed.messageKey });

    return inserted.length > 0;
  }

  public async markCompleted(
    channelId: string,
    messageTs: string,
    completedAt: string,
  ): Promise<void> {
    const messageKey = MessageAnalysisStore.buildMessageKey(channelId, messageTs);
    await this.db
      .update(messageAnalysisProcessed)
      .set({ status: "completed", completedAt })
      .where(eq(messageAnalysisProcessed.messageKey, messageKey));
  }

  public async releaseClaim(channelId: string, messageTs: string): Promise<void> {
    const messageKey = MessageAnalysisStore.buildMessageKey(channelId, messageTs);
    await this.db
      .delete(messageAnalysisProcessed)
      .where(eq(messageAnalysisProcessed.messageKey, messageKey));
  }
}
