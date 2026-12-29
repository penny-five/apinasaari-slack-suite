import type { SlackDownloadedFile } from "./schemas";

const MAX_REDIRECTS = 3;

interface SlackFileDownloaderOptions {
  readonly botToken: string;
  readonly fetchFn: typeof fetch;
}

export class SlackFileDownloader {
  private readonly botToken: string;
  private readonly fetchFn: typeof fetch;

  public constructor(options: SlackFileDownloaderOptions) {
    this.botToken = options.botToken;
    this.fetchFn = options.fetchFn;
  }

  public async download(url: string, maxBytes: number): Promise<SlackDownloadedFile> {
    const response = await this.fetchSlackHostedUrl(url);
    if (!response.ok) {
      throw new Error(`Slack file download HTTP ${response.status}`);
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader !== null) {
      const declaredSize = Number(contentLengthHeader);
      if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
        throw new Error(`Slack file exceeds max size (${declaredSize} > ${maxBytes})`);
      }
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new Error("Slack file download returned empty body");
    }
    if (bytes.byteLength > maxBytes) {
      throw new Error(`Slack file exceeds max size (${bytes.byteLength} > ${maxBytes})`);
    }

    const rawContentType = response.headers.get("content-type") ?? "application/octet-stream";
    const mimeType =
      rawContentType.split(";")[0]?.trim().toLowerCase() ?? "application/octet-stream";
    return { bytes, mimeType };
  }

  private async fetchSlackHostedUrl(initialUrl: string): Promise<Response> {
    let currentUrl = this.parseSlackUrl(initialUrl);
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      const headers: Record<string, string> = this.isSlackHost(currentUrl)
        ? { Authorization: `Bearer ${this.botToken}` }
        : {};
      const response = await this.fetchFn(currentUrl.toString(), {
        method: "GET",
        headers,
        redirect: "manual",
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error(
            `Slack file download redirect missing location (HTTP ${response.status})`,
          );
        }
        currentUrl = new URL(location, currentUrl);
        if (currentUrl.protocol !== "https:") {
          throw new Error(`Refusing non-HTTPS redirect for Slack file: ${currentUrl.protocol}`);
        }
        continue;
      }

      return response;
    }

    throw new Error("Slack file download exceeded maximum redirect count");
  }

  private parseSlackUrl(rawUrl: string): URL {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || !this.isSlackHost(parsed)) {
      throw new Error(`Refusing to send Slack credentials to untrusted host: ${parsed.hostname}`);
    }
    return parsed;
  }

  private isSlackHost(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return host === "slack.com" || host.endsWith(".slack.com");
  }
}
