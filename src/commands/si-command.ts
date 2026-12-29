import { desc, eq } from "drizzle-orm";
import { jobRuns } from "../db/schema";
import type { JobRegistry } from "../jobs/registry";
import { contextBlock, type SlackCommandResponse, sectionBlock } from "../slack/blocks";
import { BaseSlashCommand } from "./base-command";
import { EmojiResolver } from "./pomputin/emoji-resolver";
import { PomputinUserError } from "./pomputin/errors";
import { PomputinService } from "./pomputin/service";
import type { CommandContext } from "./types";

export class SiCommand extends BaseSlashCommand {
  public override readonly command = "/si";
  public override readonly description = "SI-daddari-komennot (status, pomputin, help)";

  private readonly jobRegistry: JobRegistry;
  private readonly pomputinService: PomputinService;

  public constructor(jobRegistry: JobRegistry) {
    super();
    this.jobRegistry = jobRegistry;
    this.pomputinService = new PomputinService();
  }

  public override async handle(ctx: CommandContext): Promise<SlackCommandResponse> {
    const trimmed = ctx.payload.text.trim();
    const tokens = trimmed.length > 0 ? trimmed.split(/\s+/) : [];
    const firstToken = tokens[0];
    const subcommand = firstToken ? firstToken.toLowerCase() : "help";

    if (subcommand === "status") {
      return this.handleStatus(ctx);
    }

    if (subcommand === "pomputin") {
      return this.handlePomputin(ctx, tokens.slice(1));
    }

    if (subcommand === "help") {
      return {
        response_type: "ephemeral",
        text: "SI-daddari-komennot: `/si status`, `/si pomputin :emoji:`, `/si help`",
        blocks: [
          sectionBlock(
            "*SI-daddari*\n• `/si status` — näytä viimeisimmät ajastettujen bottien ajot\n• `/si pomputin :emoji:` — luo pomppiva GIF-versio olemassa olevasta emojista\n• `/si help` — näytä käytettävissä olevat komennot",
          ),
        ],
      };
    }

    return {
      response_type: "ephemeral",
      text: `Tuntematon alikomento \`${subcommand}\`. Katso käytettävissä olevat komennot komennolla \`/si help\`.`,
    };
  }

  private handlePomputin(ctx: CommandContext, args: readonly string[]): SlackCommandResponse {
    const rawEmoji = args[0];
    if (!rawEmoji || args.length > 1) {
      return {
        response_type: "ephemeral",
        text: "Käyttö: `/si pomputin :emoji:` (esim. `/si pomputin :varhasormi:`).",
      };
    }

    let emojiName: string;
    try {
      emojiName = EmojiResolver.parseEmojiName(rawEmoji);
    } catch (error) {
      const message =
        error instanceof PomputinUserError
          ? error.message
          : "Anna kelvollinen `#apinasaari`-emojin nimi, esim. `/si pomputin :varhasormi:`.";
      return {
        response_type: "ephemeral",
        text: message,
      };
    }

    ctx.waitUntil(this.pomputinService.execute(ctx, emojiName));

    return {
      response_type: "ephemeral",
      text: `Luodaan pomppivaa GIF-versiota emojista \`:${emojiName}:\`...`,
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
        lines.push(`• \`${job.id}\`: ei vielä tallennettuja ajoja`);
      } else {
        lines.push(
          `• \`${job.id}\`: *${latest.status}* (${latest.finishedAt}, julkaistu: ${latest.itemsAnnounced})`,
        );
      }
    }

    return {
      response_type: "ephemeral",
      text: `SI-daddari (${ctx.config.appEnv}) tila`,
      blocks: [
        sectionBlock(`*SI-daddari* (\`${ctx.config.appEnv}\`)\n${lines.join("\n")}`),
        contextBlock(`Alue: ${ctx.config.storeRegion} | Aikavyöhyke: ${ctx.config.timeZone}`),
      ],
    };
  }
}
