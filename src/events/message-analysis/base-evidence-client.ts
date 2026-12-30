import type { AppLogger } from "../../lib/logger";

export interface EvidenceClientOptions {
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
}
