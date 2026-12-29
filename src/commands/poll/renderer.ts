import type { KnownBlock } from "@slack/types";
import { escapeSlackMrkdwn } from "../../lib/text";
import {
  buttonActionsBlock,
  contextBlock,
  dividerBlock,
  sectionBlock,
  sectionWithButtonBlock,
} from "../../slack/blocks";
import type { PollRecord, PollVoteRecord, PollWithVotes } from "./store";

const BAR_WIDTH = 10;

interface RenderedPoll {
  readonly text: string;
  readonly blocks: readonly KnownBlock[];
}

export class PollRenderer {
  public static readonly VOTE_ACTION_PREFIX = "poll_vote:";
  public static readonly CLOSE_ACTION_PREFIX = "poll_close:";

  public render(view: PollWithVotes): RenderedPoll {
    const { poll, votes } = view;
    const votersByOption = this.groupVotersByOption(poll.options.length, votes);
    const totalVotes = votes.length;
    const maxVotes = this.findMaxVotes(votersByOption);

    const blocks: KnownBlock[] = [this.buildHeaderBlock(poll), dividerBlock()];

    for (const [index, option] of poll.options.entries()) {
      const voters = votersByOption[index] ?? [];
      const isLeader = poll.isClosed && maxVotes > 0 && voters.length === maxVotes;
      const optionMrkdwn = this.formatOptionMrkdwn({
        index,
        label: option,
        voters,
        totalVotes,
        isAnonymous: poll.isAnonymous,
        isLeader,
      });

      if (poll.isClosed) {
        blocks.push(sectionBlock(optionMrkdwn));
      } else {
        blocks.push(
          sectionWithButtonBlock({
            mrkdwn: optionMrkdwn,
            buttonLabel: "Äänestä",
            actionId: `${PollRenderer.VOTE_ACTION_PREFIX}${poll.id}:${index}`,
            value: String(index),
          }),
        );
      }
    }

    blocks.push(dividerBlock());
    blocks.push(contextBlock(this.formatFooter(poll, totalVotes)));

    if (!poll.isClosed) {
      blocks.push(
        buttonActionsBlock({
          label: "Sulje äänestys",
          actionId: `${PollRenderer.CLOSE_ACTION_PREFIX}${poll.id}`,
          value: poll.id,
          style: "danger",
        }),
      );
    }

    const statusSuffix = poll.isClosed ? " (suljettu)" : "";
    return {
      text: `Äänestys${statusSuffix}: ${poll.question}`,
      blocks,
    };
  }

  private buildHeaderBlock(poll: PollRecord): KnownBlock {
    const titlePrefix = poll.isClosed ? "*Äänestys (suljettu):*" : "*Äänestys:*";
    return sectionBlock(`${titlePrefix} ${escapeSlackMrkdwn(poll.question)}`);
  }

  private groupVotersByOption(
    optionCount: number,
    votes: readonly PollVoteRecord[],
  ): readonly (readonly string[])[] {
    const groups: string[][] = Array.from({ length: optionCount }, () => []);
    for (const vote of votes) {
      const bucket = groups[vote.optionIndex];
      if (bucket !== undefined) {
        bucket.push(vote.userId);
      }
    }
    return groups;
  }

  private findMaxVotes(votersByOption: readonly (readonly string[])[]): number {
    let max = 0;
    for (const voters of votersByOption) {
      if (voters.length > max) {
        max = voters.length;
      }
    }
    return max;
  }

  private formatOptionMrkdwn(params: {
    readonly index: number;
    readonly label: string;
    readonly voters: readonly string[];
    readonly totalVotes: number;
    readonly isAnonymous: boolean;
    readonly isLeader: boolean;
  }): string {
    const count = params.voters.length;
    const percentage = params.totalVotes > 0 ? Math.round((count / params.totalVotes) * 100) : 0;
    const filled = Math.round((percentage / 100) * BAR_WIDTH);
    const bar = `${"█".repeat(filled)}${"░".repeat(BAR_WIDTH - filled)}`;
    const countText = count === 1 ? "1 ääni" : `${count} ääntä`;
    const leaderTag = params.isLeader ? " *(Eniten ääniä)*" : "";

    const lines = [
      `*${params.index + 1}. ${escapeSlackMrkdwn(params.label)}*${leaderTag}`,
      `\`${bar}\` ${percentage} % (${countText})`,
    ];

    if (!params.isAnonymous && params.voters.length > 0) {
      const mentions = params.voters.map((userId) => `<@${userId}>`).join(", ");
      lines.push(mentions);
    }

    return lines.join("\n");
  }

  private formatFooter(poll: PollRecord, totalVotes: number): string {
    const mode = poll.allowMultiple ? "Monivalinta" : "Yksivalinta";
    const parts = [`Ääniä yhteensä: ${totalVotes}`, mode];
    if (poll.isAnonymous) {
      parts.push("Anonyymi");
    }
    parts.push(`Luoja: <@${poll.creatorUserId}>`);
    return parts.join(" · ");
  }
}
