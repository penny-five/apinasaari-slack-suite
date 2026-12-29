import type { AppLogger } from "../../lib/logger";
import type { EvidenceItem } from "./evidence-types";

interface EvidenceClientOptions {
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
}

export abstract class BaseEvidenceClient {
  protected readonly fetchFn: typeof fetch;
  protected readonly logger: AppLogger;

  public constructor(options: EvidenceClientOptions) {
    this.fetchFn = options.fetchFn;
    this.logger = options.logger;
  }

  public abstract lookup(queries: readonly string[]): Promise<readonly EvidenceItem[]>;
}
