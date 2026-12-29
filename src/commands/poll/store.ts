import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../../db/client";
import { pollPolls, pollVotes } from "./schema";

const optionsJsonSchema = z.array(z.string().min(1)).min(2);

export interface PollRecord {
  readonly id: string;
  readonly channelId: string;
  readonly messageTs: string | null;
  readonly creatorUserId: string;
  readonly question: string;
  readonly options: readonly string[];
  readonly allowMultiple: boolean;
  readonly isAnonymous: boolean;
  readonly isClosed: boolean;
  readonly createdAt: string;
  readonly closedAt: string | null;
}

export interface PollVoteRecord {
  readonly pollId: string;
  readonly userId: string;
  readonly optionIndex: number;
  readonly votedAt: string;
}

export interface PollWithVotes {
  readonly poll: PollRecord;
  readonly votes: readonly PollVoteRecord[];
}

export class PollStore {
  private readonly db: Database;

  public constructor(db: Database) {
    this.db = db;
  }

  public async createPoll(params: {
    readonly id: string;
    readonly channelId: string;
    readonly creatorUserId: string;
    readonly question: string;
    readonly options: readonly string[];
    readonly allowMultiple: boolean;
    readonly isAnonymous: boolean;
    readonly createdAt: string;
  }): Promise<PollRecord> {
    await this.db.insert(pollPolls).values({
      id: params.id,
      channelId: params.channelId,
      messageTs: null,
      creatorUserId: params.creatorUserId,
      question: params.question,
      optionsJson: JSON.stringify(params.options),
      allowMultiple: params.allowMultiple,
      isAnonymous: params.isAnonymous,
      isClosed: false,
      createdAt: params.createdAt,
      closedAt: null,
    });

    return {
      id: params.id,
      channelId: params.channelId,
      messageTs: null,
      creatorUserId: params.creatorUserId,
      question: params.question,
      options: params.options,
      allowMultiple: params.allowMultiple,
      isAnonymous: params.isAnonymous,
      isClosed: false,
      createdAt: params.createdAt,
      closedAt: null,
    };
  }

  public async attachMessage(pollId: string, channelId: string, messageTs: string): Promise<void> {
    await this.db.update(pollPolls).set({ channelId, messageTs }).where(eq(pollPolls.id, pollId));
  }

  public async getPollWithVotes(pollId: string): Promise<PollWithVotes | null> {
    const [row] = await this.db.select().from(pollPolls).where(eq(pollPolls.id, pollId)).limit(1);

    if (!row) {
      return null;
    }

    const parsedOptions = optionsJsonSchema.parse(JSON.parse(row.optionsJson));
    const votes = await this.db
      .select()
      .from(pollVotes)
      .where(eq(pollVotes.pollId, pollId))
      .orderBy(asc(pollVotes.votedAt), asc(pollVotes.userId));

    return {
      poll: {
        id: row.id,
        channelId: row.channelId,
        messageTs: row.messageTs,
        creatorUserId: row.creatorUserId,
        question: row.question,
        options: parsedOptions,
        allowMultiple: row.allowMultiple,
        isAnonymous: row.isAnonymous,
        isClosed: row.isClosed,
        createdAt: row.createdAt,
        closedAt: row.closedAt,
      },
      votes,
    };
  }

  public async toggleVote(params: {
    readonly poll: PollRecord;
    readonly userId: string;
    readonly optionIndex: number;
    readonly votedAt: string;
  }): Promise<void> {
    const { poll, userId, optionIndex, votedAt } = params;
    const [existing] = await this.db
      .select()
      .from(pollVotes)
      .where(
        and(
          eq(pollVotes.pollId, poll.id),
          eq(pollVotes.userId, userId),
          eq(pollVotes.optionIndex, optionIndex),
        ),
      )
      .limit(1);

    if (existing) {
      await this.db
        .delete(pollVotes)
        .where(
          and(
            eq(pollVotes.pollId, poll.id),
            eq(pollVotes.userId, userId),
            eq(pollVotes.optionIndex, optionIndex),
          ),
        );
      return;
    }

    if (!poll.allowMultiple) {
      await this.db
        .delete(pollVotes)
        .where(and(eq(pollVotes.pollId, poll.id), eq(pollVotes.userId, userId)));
    }

    await this.db
      .insert(pollVotes)
      .values({
        pollId: poll.id,
        userId,
        optionIndex,
        votedAt,
      })
      .onConflictDoNothing();
  }

  public async closePoll(pollId: string, closedAt: string): Promise<void> {
    await this.db
      .update(pollPolls)
      .set({ isClosed: true, closedAt })
      .where(eq(pollPolls.id, pollId));
  }
}
