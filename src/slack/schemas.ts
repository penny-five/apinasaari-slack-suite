import { z } from "zod";

export const slackApiResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  ts: z.string().optional(),
});

export const slackEmojiListResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  emoji: z.record(z.string(), z.string()).optional(),
});

export const slackConversationsOpenResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channel: z.object({ id: z.string().min(1) }).optional(),
});

export const slackGetUploadUrlResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  upload_url: z.url().optional(),
  file_id: z.string().min(1).optional(),
});

const slackFileSchema = z.object({
  id: z.string().min(1),
  mimetype: z.string().optional(),
  size: z.number().int().nonnegative().optional(),
  thumb_1024: z.url().optional(),
  thumb_960: z.url().optional(),
  thumb_720: z.url().optional(),
  url_private_download: z.url().optional(),
  url_private: z.url().optional(),
});

const slackAttachmentSchema = z.object({
  author_name: z.string().optional(),
  title: z.string().optional(),
  pretext: z.string().optional(),
  text: z.string().optional(),
  fallback: z.string().optional(),
  from_url: z.string().optional(),
});

const slackHistoryMessageSchema = z.object({
  ts: z.string().min(1),
  thread_ts: z.string().min(1).optional(),
  user: z.string().min(1).optional(),
  text: z.string().optional(),
  bot_id: z.string().min(1).optional(),
  subtype: z.string().min(1).optional(),
  files: z.array(slackFileSchema).optional(),
  attachments: z.array(slackAttachmentSchema).optional(),
});

export const slackConversationsHistoryResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  messages: z.array(slackHistoryMessageSchema).optional(),
});

export const slackGetPermalinkResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  permalink: z.url().optional(),
});

export type SlackFetchedFile = z.infer<typeof slackFileSchema>;
export type SlackFetchedMessage = z.infer<typeof slackHistoryMessageSchema>;

export interface SlackMessageWithContext {
  readonly message: SlackFetchedMessage;
  readonly contextMessages: readonly SlackFetchedMessage[];
}

export interface SlackPostResult {
  readonly ok: true;
  readonly ts?: string;
  readonly dryRun: boolean;
}

export interface SlackEphemeralPayload {
  readonly channel: string;
  readonly user: string;
  readonly text: string;
}

export interface SlackDownloadedFile {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
}

export interface SlackFileUploadOptions {
  readonly channelId: string;
  readonly filename: string;
  readonly title: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly initialComment?: string;
}

export interface CompleteUploadPayload {
  readonly files: readonly [{ readonly id: string; readonly title: string }];
  readonly channel_id: string;
  readonly initial_comment?: string;
}

export interface SlackFileUploadResult {
  readonly ok: true;
  readonly fileId?: string;
  readonly dryRun: boolean;
}
