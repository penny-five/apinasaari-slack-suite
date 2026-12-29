import { desc, eq } from "drizzle-orm";
import { jobRuns } from "../db/schema";
import type { JobRegistry } from "../jobs/registry";
import { contextBlock, type SlackCommandResponse, sectionBlock } from "../slack/blocks";
import { BaseSlashCommand } from "./base-command";
import type { CommandContext } from "./types";

export class SiCommand extends BaseSlashCommand {
  public override readonly command = "/si";
  public override readonly description = "SI-daddari umbrella command (status, help)";

  private readonly jobRegistry: JobRegistry;

  public constructor(jobRegistry: JobRegistry) {
    super();
    this.jobRegistry = jobRegistry;
  }

  public override async handle(ctx: CommandContext): Promise<SlackCommandResponse> {
    const trimmed = ctx.payload.text.trim();
    const firstToken = trimmed.length > 0 ? trimmed.split(/\s+/)[0] : undefined;
    const subcommand = firstToken ? firstToken.toLowerCase() : "help";

    if (subcommand === "status") {
      return this.handleStatus(ctx);
    }

    if (subcommand === "help") {
      return {
        response_type: "ephemeral",
        text: "SI-daddari commands: `/si status`, `/si help`",
        blocks: [
          sectionBlock(
            `${ctx.config.slack.iconEmoji} *SI-daddari*\n• \`/si status\` — show recent scheduled bot runs\n• \`/si help\` — show available commands`,
          ),
        ],
      };
    }

    return {
      response_type: "ephemeral",
      text: `Unknown subcommand \`${subcommand}\`. Try \`/si help\`.`,
    };
  }

  private async handleStatus(ctx: CommandContext): Promise<SlackCommandResponse> {
    const lines: string[] = [];
    for (const job of this.jobRegistry.list()) {
      const [latest] = await ctx.db
        .select()
        .from(jobRuns)
        .where(eq(jobRuns.jobId, job.id))
        .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
        .limit(1);

      if (!latest) {
        lines.push(`• \`${job.id}\`: no runs recorded yet`);
      } else {
        lines.push(
          `• \`${job.id}\`: *${latest.status}* (${latest.finishedAt}, announced: ${latest.itemsAnnounced})`,
        );
      }
    }

    return {
      response_type: "ephemeral",
      text: `SI-daddari (${ctx.config.appEnv}) status`,
      blocks: [
        sectionBlock(
          `${ctx.config.slack.iconEmoji} *SI-daddari* (\`${ctx.config.appEnv}\`)\n${lines.join("\n")}`,
        ),
        contextBlock(`Region: ${ctx.config.storeRegion} | Timezone: ${ctx.config.timeZone}`),
      ],
    };
  }
}
