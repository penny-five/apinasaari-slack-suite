import { desc, eq } from "drizzle-orm";
import { jobRuns } from "../db/schema";
import type { JobRegistry } from "../jobs/registry";
import { escapeSlackMrkdwn } from "../lib/text";
import { formatFinnishDateTime, instantFromIso } from "../lib/time";
import { metaContextBlock, type SlackCommandResponse, sectionBlock } from "../slack/blocks";
import { BaseSlashCommand } from "./base-command";
import {
  createLiipaistuminenEffect,
  createPartytinEffect,
  createPomputinEffect,
  createVinceEffect,
  type EmojiAnimationEffect,
} from "./emoji-animation/effects";
import { EmojiResolver } from "./emoji-animation/emoji-resolver";
import { EmojiAnimationUserError } from "./emoji-animation/errors";
import { EmojiAnimationService } from "./emoji-animation/service";
import { HaikuGenerator } from "./haiku/generator";
import { HaikuService } from "./haiku/service";
import { PollInputParser } from "./poll/parser";
import { PollService } from "./poll/service";
import type { CommandContext } from "./types";

export class SiCommand extends BaseSlashCommand {
  public override readonly command = "/si";
  public override readonly description = "SI-daddari-komennot (katso /si help)";

  private readonly jobRegistry: JobRegistry;
  private readonly emojiAnimationService: EmojiAnimationService;
  private readonly emojiAnimationEffects: readonly EmojiAnimationEffect[];
  private readonly haikuService: HaikuService;
  private readonly pollParser: PollInputParser;
  private readonly pollService: PollService;

  public constructor(jobRegistry: JobRegistry) {
    super();
    this.jobRegistry = jobRegistry;
    this.emojiAnimationService = new EmojiAnimationService();
    this.emojiAnimationEffects = [
      createPomputinEffect(),
      createVinceEffect(),
      createPartytinEffect(),
      createLiipaistuminenEffect(),
    ];
    this.haikuService = new HaikuService();
    this.pollParser = new PollInputParser();
    this.pollService = new PollService();
  }

  public override async handle(ctx: CommandContext): Promise<SlackCommandResponse> {
    const commandName = this.resolveCommandName(ctx);
    const trimmed = ctx.payload.text.trim();
    const tokens = trimmed.length > 0 ? trimmed.split(/\s+/) : [];
    const firstToken = tokens[0];
    const subcommand = firstToken ? firstToken.toLowerCase() : "help";

    if (subcommand === "status") {
      return this.handleStatus(ctx);
    }

    if (subcommand === "haiku") {
      const rawSubject = firstToken ? trimmed.slice(firstToken.length) : "";
      return this.handleHaiku(ctx, commandName, rawSubject);
    }

    if (subcommand === "aanestys" || subcommand === "poll") {
      const rawPollArgs = firstToken ? trimmed.slice(firstToken.length) : "";
      return this.handlePoll(ctx, commandName, rawPollArgs);
    }

    const effect = this.emojiAnimationEffects.find((entry) => {
      return entry.subcommand === subcommand;
    });
    if (effect !== undefined) {
      return this.handleEmojiAnimation(ctx, commandName, effect, tokens.slice(1));
    }

    if (subcommand === "help") {
      return this.buildHelpResponse(commandName);
    }

    return {
      response_type: "ephemeral",
      text: `Tuntematon alikomento \`${subcommand}\`. Katso käytettävissä olevat komennot komennolla \`${commandName} help\`.`,
    };
  }

  private resolveCommandName(ctx: CommandContext): string {
    const incoming = ctx.payload.command.trim();
    if (incoming.length > 0) {
      return incoming;
    }
    return this.command;
  }

  private formatJobStatus(status: string): string {
    if (status === "success") {
      return "onnistui";
    }
    if (status === "error") {
      return "epäonnistui";
    }
    return status;
  }

  private buildHelpResponse(commandName: string): SlackCommandResponse {
    const effectCommands = this.emojiAnimationEffects.map((effect) => {
      return `\`${commandName} ${effect.subcommand} :emoji:\``;
    });
    const effectLines = this.emojiAnimationEffects.map((effect) => {
      return `• \`${commandName} ${effect.subcommand} :emoji:\` — ${effect.helpDescription}`;
    });
    const lines = [
      "*SI-daddari*",
      `• \`${commandName} status\` — näytä ajastettujen bottien viimeisimmät ajot`,
      ...effectLines,
      `• \`${commandName} haiku <aihe>\` — kirjoita suomenkielinen haikuruno annetusta aiheesta`,
      `• \`${commandName} aanestys "Kysymys" "Vaihtoehto 1" "Vaihtoehto 2"\` — luo äänestys kanavalle (\`--monivalinta\`, \`--anonyymi\`)`,
      `• \`${commandName} help\` — näytä käytettävissä olevat komennot`,
    ];

    return {
      response_type: "ephemeral",
      text: `SI-daddari-komennot: \`${commandName} status\`, ${effectCommands.join(", ")}, \`${commandName} haiku <aihe>\`, \`${commandName} aanestys "Kysymys" "Vaihtoehto 1" "Vaihtoehto 2"\`, \`${commandName} help\``,
      blocks: [sectionBlock(lines.join("\n"))],
    };
  }

  private handlePoll(
    ctx: CommandContext,
    commandName: string,
    rawArgs: string,
  ): SlackCommandResponse {
    const parsed = this.pollParser.parse(rawArgs, commandName);
    if (!parsed.ok) {
      return {
        response_type: "ephemeral",
        text: parsed.errorMessage,
      };
    }

    ctx.waitUntil(this.pollService.createAndPost(ctx, parsed.data));

    return {
      response_type: "ephemeral",
      text: `Luodaan äänestystä "${escapeSlackMrkdwn(parsed.data.question)}"…`,
    };
  }

  private handleHaiku(
    ctx: CommandContext,
    commandName: string,
    rawSubject: string,
  ): SlackCommandResponse {
    const subject = HaikuGenerator.normalizeSubject(rawSubject);
    if (subject.length === 0) {
      return {
        response_type: "ephemeral",
        text: `Käyttö: \`${commandName} haiku <aihe>\` (esim. \`${commandName} haiku syksyinen metsä\`).`,
      };
    }

    if (subject.length > HaikuGenerator.MAX_SUBJECT_LENGTH) {
      return {
        response_type: "ephemeral",
        text: `Aihe on liian pitkä (enintään ${HaikuGenerator.MAX_SUBJECT_LENGTH} merkkiä). Anna lyhyempi aihe.`,
      };
    }

    ctx.waitUntil(this.haikuService.execute(ctx, subject));

    return {
      response_type: "ephemeral",
      text: `Kirjoitetaan haikua aiheesta "${escapeSlackMrkdwn(subject)}"…`,
    };
  }

  private handleEmojiAnimation(
    ctx: CommandContext,
    commandName: string,
    effect: EmojiAnimationEffect,
    args: readonly string[],
  ): SlackCommandResponse {
    const rawEmoji = args[0];
    if (!rawEmoji || args.length > 1) {
      return {
        response_type: "ephemeral",
        text: `Käyttö: \`${commandName} ${effect.subcommand} :emoji:\` (esim. \`${commandName} ${effect.subcommand} :varhasormi:\`).`,
      };
    }

    let emojiName: string;
    try {
      emojiName = EmojiResolver.parseEmojiName(rawEmoji);
    } catch (error) {
      let message = `Anna kelvollinen Slack-emojin nimi, esim. \`${commandName} ${effect.subcommand} :varhasormi:\`.`;
      if (error instanceof EmojiAnimationUserError) {
        message = error.message;
      }
      return {
        response_type: "ephemeral",
        text: message,
      };
    }

    ctx.waitUntil(this.emojiAnimationService.execute(ctx, effect, emojiName));

    return {
      response_type: "ephemeral",
      text: `Luodaan ${effect.adjectivePartitive} GIF-versiota emojista \`:${emojiName}:\`…`,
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
        const statusLabel = this.formatJobStatus(latest.status);
        const finishedLabel = formatFinnishDateTime(
          instantFromIso(latest.finishedAt),
          ctx.config.timeZone,
        );
        lines.push(
          `• \`${job.id}\`: *${statusLabel}* (${finishedLabel}, julkaistu: ${latest.itemsAnnounced})`,
        );
      }
    }

    return {
      response_type: "ephemeral",
      text: `SI-daddarin (${ctx.config.appEnv}) tila`,
      blocks: [
        sectionBlock(`*SI-daddari* (\`${ctx.config.appEnv}\`)\n${lines.join("\n")}`),
        metaContextBlock([
          `Alue: ${ctx.config.storeRegion}`,
          `Aikavyöhyke: ${ctx.config.timeZone}`,
        ]),
      ],
    };
  }
}
