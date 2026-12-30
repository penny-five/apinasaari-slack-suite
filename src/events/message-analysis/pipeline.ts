import type { AppLogger } from "../../lib/logger";
import type { SlackFetchedMessage } from "../../slack/schemas";
import type { MessageCategoryKey } from "./categories";
import { EvidenceToolkit } from "./evidence-toolkit";
import { FactChecker } from "./fact-checker";
import { MessageAnalyzer } from "./message-analyzer";
import type { FactCheckResult, MessageAnalysisImage } from "./models";
import { VisionDescriber } from "./vision-describer";

const PIPELINE_TIMEOUT_MS = 27_000;
const MAX_CONTEXT_MESSAGE_CHARS = 350;
const MAX_TOTAL_CONTEXT_CHARS = 2000;

interface PipelineRunParams {
  readonly ai: Ai;
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
  readonly text: string | undefined;
  readonly images: readonly MessageAnalysisImage[];
  readonly contextLines: readonly string[];
}

interface PipelineRunResult {
  readonly categories: readonly MessageCategoryKey[];
  readonly factCheck: FactCheckResult | null;
}

export class MessageAnalysisPipeline {
  private readonly visionDescriber: VisionDescriber;
  private readonly analyzer: MessageAnalyzer;
  private readonly factChecker: FactChecker;

  public constructor() {
    this.visionDescriber = new VisionDescriber();
    this.analyzer = new MessageAnalyzer();
    this.factChecker = new FactChecker();
  }

  public static extractMessageText(message: SlackFetchedMessage): string | undefined {
    const parts: string[] = [];
    const body = message.text?.trim();
    if (body) {
      parts.push(body);
    }

    for (const attachment of message.attachments ?? []) {
      const preview = MessageAnalysisPipeline.formatAttachmentPreview(attachment);
      if (preview !== undefined) {
        parts.push(preview);
      }
    }

    return parts.length > 0 ? parts.join("\n\n") : undefined;
  }

  private static formatAttachmentPreview(
    attachment: NonNullable<SlackFetchedMessage["attachments"]>[number],
  ): string | undefined {
    const title = attachment.title?.trim();
    const author = attachment.author_name?.trim();
    const text =
      attachment.text?.trim() || attachment.pretext?.trim() || attachment.fallback?.trim();
    const pieces = [author, title, text !== title ? text : undefined].filter(
      (piece): piece is string => Boolean(piece),
    );
    return pieces.length > 0 ? `Linkin esikatselu: ${pieces.join(" — ")}` : undefined;
  }

  public static formatContextLines(messages: readonly SlackFetchedMessage[]): string[] {
    const speakerLabels = new Map<string, string>();
    const lines: string[] = [];
    let totalChars = 0;

    for (const message of messages) {
      const text = message.text?.replace(/\s+/g, " ").trim();
      if (!text || text.length === 0) {
        continue;
      }

      const speakerLabel = MessageAnalysisPipeline.resolveSpeakerLabel(message, speakerLabels);
      const line = `${speakerLabel}: ${text.slice(0, MAX_CONTEXT_MESSAGE_CHARS)}`;
      if (totalChars + line.length > MAX_TOTAL_CONTEXT_CHARS) {
        break;
      }
      totalChars += line.length;
      lines.push(line);
    }

    return lines;
  }

  private static resolveSpeakerLabel(
    message: SlackFetchedMessage,
    speakerLabels: Map<string, string>,
  ): string {
    if (message.bot_id !== undefined || message.subtype === "bot_message") {
      return "Botti";
    }

    const speakerId = message.user ?? "unknown";
    const existing = speakerLabels.get(speakerId);
    if (existing !== undefined) {
      return existing;
    }

    const created = `Osallistuja ${String.fromCharCode(65 + (speakerLabels.size % 26))}`;
    speakerLabels.set(speakerId, created);
    return created;
  }

  public async run(params: PipelineRunParams): Promise<PipelineRunResult> {
    return this.runWithTimeout(this.execute(params), PIPELINE_TIMEOUT_MS);
  }

  private async execute(params: PipelineRunParams): Promise<PipelineRunResult> {
    const imageDescription = await this.visionDescriber.describe(params.ai, params.images);
    const intake = await this.analyzer.analyze(params.ai, {
      ...(params.text !== undefined ? { text: params.text } : {}),
      ...(imageDescription !== undefined ? { imageDescription } : {}),
      ...(params.contextLines.length > 0 ? { contextLines: params.contextLines } : {}),
    });

    params.logger.info(
      {
        categories: intake.categories,
        summaryClaim: intake.summaryClaim,
        isImplicit: intake.isImplicit,
        subClaimCount: intake.subClaims.length,
        hasImageDescription: imageDescription !== undefined,
      },
      "message_analysis.intake_completed",
    );

    if (intake.summaryClaim === null || intake.subClaims.length === 0) {
      return { categories: intake.categories, factCheck: null };
    }

    const toolkit = new EvidenceToolkit({ fetchFn: params.fetchFn, logger: params.logger });
    const outcome = await this.factChecker.verify(params.ai, {
      summaryClaim: intake.summaryClaim,
      isImplicit: intake.isImplicit,
      subClaims: intake.subClaims,
      ...(params.contextLines.length > 0 ? { contextLines: params.contextLines } : {}),
      toolkit,
    });

    params.logger.info(
      {
        verdict: outcome.result.verdict,
        researchRounds: outcome.researchRounds,
        toolCallsUsed: outcome.toolCallsUsed,
        verifiedSourceCount: outcome.result.sources.length,
      },
      "message_analysis.fact_check_completed",
    );

    return { categories: intake.categories, factCheck: outcome.result };
  }

  private async runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(`Message analysis timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }
}
