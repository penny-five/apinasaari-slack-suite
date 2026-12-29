interface PartialJobFailureOptions {
  readonly message: string;
  readonly itemsAnnounced: number;
  readonly failedCount: number;
}

export class PartialJobFailureError extends Error {
  public readonly itemsAnnounced: number;
  public readonly failedCount: number;

  public constructor(options: PartialJobFailureOptions) {
    super(options.message);
    this.name = "PartialJobFailureError";
    this.itemsAnnounced = options.itemsAnnounced;
    this.failedCount = options.failedCount;
  }
}
