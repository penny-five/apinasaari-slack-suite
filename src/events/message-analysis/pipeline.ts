import type { AppLogger } from "../../lib/logger";
import type { SlackFetchedMessage } from "../../slack/schemas";
import type { MessageCategoryKey } from "./categories";
import { ClaimExtractor } from "./claim-extractor";
import { EvidenceGatherer } from "./evidence";
import { FactChecker, type FactCheckResult } from "./fact-checker";
import { ClefTriage, type MessageAnalysisImage } from "./triage";

const PIPELINE_TIMEOUT_MS = 25_000;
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
  private readonly triage: ClefTriage;
  private readonly claimExtractor: ClaimExtractor;
  private readonly factChecker: FactChecker;

  public constructor() {
    this.triage = new ClefTriage();
    this.claimExtractor = new ClaimExtractor();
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

      const speakerId = message.user ?? "unknown";
      let speakerLabel = speakerLabels.get(speakerId);
      if (!speakerLabel) {
        speakerLabel = `Osallistuja ${String.fromCharCode(65 + (speakerLabels.size % 26))}`;
        speakerLabels.set(speakerId, speakerLabel);
      }

      const line = `${speakerLabel}: ${text.slice(0, MAX_CONTEXT_MESSAGE_CHARS)}`;
      if (totalChars + line.length > MAX_TOTAL_CONTEXT_CHARS) {
        break;
      }
      totalChars += line.length;
      lines.push(line);
    }

    return lines;
  }

  public async run(params: PipelineRunParams): Promise<PipelineRunResult> {
    return this.runWithTimeout(this.execute(params), PIPELINE_TIMEOUT_MS);
  }

  private async execute(params: PipelineRunParams): Promise<PipelineRunResult> {
    const contentInput = {
      ...(params.text !== undefined ? { text: params.text } : {}),
      images: params.images,
      ...(params.contextLines.length > 0 ? { contextLines: params.contextLines } : {}),
    };
    const triage = await this.triage.evaluate(params.ai, contentInput);
    params.logger.info(
      {
        categories: triage.categories,
        shouldFactCheck: triage.shouldFactCheck,
        factualClaimProbability: triage.factualClaimProbability,
        satireProbability: triage.satireProbability,
      },
      "message_analysis.triage_completed",
    );

    if (!triage.shouldFactCheck) {
      return { categories: triage.categories, factCheck: null };
    }

    const extracted = await this.claimExtractor.extract(params.ai, contentInput);
    if (!extracted) {
      return { categories: triage.categories, factCheck: null };
    }

    const gatherer = new EvidenceGatherer({ fetchFn: params.fetchFn, logger: params.logger });
    const evidence = await gatherer.gather({
      queries: extracted.searchQueries,
      claimDomain: extracted.claimDomain,
    });
    const factCheck = await this.factChecker.verify(params.ai, {
      claim: extracted.claim,
      evidence,
      ...(params.contextLines.length > 0 ? { contextLines: params.contextLines } : {}),
    });

    return { categories: triage.categories, factCheck };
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
