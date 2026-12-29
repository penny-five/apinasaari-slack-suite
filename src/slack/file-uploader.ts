import { SlackApiError } from "./errors";
import {
  type CompleteUploadPayload,
  type SlackFileUploadOptions,
  slackApiResponseSchema,
  slackGetUploadUrlResponseSchema,
} from "./schemas";

interface SlackFileUploaderOptions {
  readonly botToken: string;
  readonly fetchFn: typeof fetch;
}

export class SlackFileUploader {
  private readonly botToken: string;
  private readonly fetchFn: typeof fetch;

  public constructor(options: SlackFileUploaderOptions) {
    this.botToken = options.botToken;
    this.fetchFn = options.fetchFn;
  }

  public async upload(options: SlackFileUploadOptions): Promise<string> {
    const { uploadUrl, fileId } = await this.requestUploadUrl(
      options.filename,
      options.bytes.byteLength,
    );
    await this.uploadBinary(uploadUrl, options.bytes, options.contentType);
    await this.completeUpload(fileId, options);
    return fileId;
  }

  private async requestUploadUrl(
    filename: string,
    byteLength: number,
  ): Promise<{ readonly uploadUrl: string; readonly fileId: string }> {
    const formBody = new URLSearchParams({ filename, length: String(byteLength) });
    const response = await this.fetchFn("https://slack.com/api/files.getUploadURLExternal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.botToken}`,
        "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
      },
      body: formBody.toString(),
    });

    if (!response.ok) {
      throw new Error(`Slack files.getUploadURLExternal HTTP ${response.status}`);
    }

    const data = slackGetUploadUrlResponseSchema.parse(await response.json());
    if (!data.ok || !data.upload_url || !data.file_id) {
      throw new SlackApiError("files.getUploadURLExternal", data.error ?? "missing_upload_url");
    }

    return { uploadUrl: data.upload_url, fileId: data.file_id };
  }

  private async uploadBinary(
    uploadUrl: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    const response = await this.fetchFn(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: bytes,
    });

    if (!response.ok) {
      throw new Error(`Slack file binary upload HTTP ${response.status}`);
    }
  }

  private async completeUpload(fileId: string, options: SlackFileUploadOptions): Promise<void> {
    const payload: CompleteUploadPayload =
      options.initialComment !== undefined
        ? {
            files: [{ id: fileId, title: options.title }],
            channel_id: options.channelId,
            initial_comment: options.initialComment,
          }
        : {
            files: [{ id: fileId, title: options.title }],
            channel_id: options.channelId,
          };

    const response = await this.fetchFn("https://slack.com/api/files.completeUploadExternal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Slack files.completeUploadExternal HTTP ${response.status}`);
    }

    const data = slackApiResponseSchema.parse(await response.json());
    if (!data.ok) {
      throw new SlackApiError("files.completeUploadExternal", data.error ?? "unknown_error");
    }
  }
}
