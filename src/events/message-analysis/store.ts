import { and, eq, lt } from "drizzle-orm";
import type { Database } from "../../db/client";
import { instantFromIso } from "../../lib/time";
import { messageAnalysisProcessed } from "./schema";

const STALE_PROCESSING_CLAIM_MS = 60_000;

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
    const staleBeforeIso = instantFromIso(input.createdAt)
      .subtract({ milliseconds: STALE_PROCESSING_CLAIM_MS })
      .toString();

    await this.db
      .delete(messageAnalysisProcessed)
      .where(
        and(
          eq(messageAnalysisProcessed.messageKey, messageKey),
          eq(messageAnalysisProcessed.status, "processing"),
          lt(messageAnalysisProcessed.createdAt, staleBeforeIso),
        ),
      );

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
