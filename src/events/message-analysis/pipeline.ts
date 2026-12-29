import type { AppLogger } from "../../lib/logger";
import type { MessageCategoryKey } from "./categories";
import { ClaimExtractor } from "./claim-extractor";
import { FactChecker, type FactCheckResult } from "./fact-checker";
import { ClefTriage, type MessageAnalysisImage } from "./triage";
import { WikipediaClient } from "./wikipedia";

const PIPELINE_TIMEOUT_MS = 25_000;

interface PipelineRunParams {
  readonly ai: Ai;
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
  readonly text: string | undefined;
  readonly images: readonly MessageAnalysisImage[];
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

  public async run(params: PipelineRunParams): Promise<PipelineRunResult> {
    return this.runWithTimeout(this.execute(params), PIPELINE_TIMEOUT_MS);
  }

  private async execute(params: PipelineRunParams): Promise<PipelineRunResult> {
    const contentInput = {
      ...(params.text !== undefined ? { text: params.text } : {}),
      images: params.images,
    };
    const triage = await this.triage.evaluate(params.ai, contentInput);

    if (!triage.shouldFactCheck) {
      return { categories: triage.categories, factCheck: null };
    }

    const extracted = await this.claimExtractor.extract(params.ai, contentInput);
    if (!extracted) {
      return { categories: triage.categories, factCheck: null };
    }

    const wikipedia = new WikipediaClient({ fetchFn: params.fetchFn, logger: params.logger });
    const articles = await wikipedia.lookup(extracted.searchQueries);
    const factCheck = await this.factChecker.verify(params.ai, {
      claim: extracted.claim,
      articles,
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
