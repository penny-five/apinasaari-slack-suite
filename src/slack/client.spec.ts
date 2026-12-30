import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../lib/logger";
import { SlackClient } from "./client";
import { SlackApiError } from "./errors";

const createSilentLogger = () => {
  return createLogger({
    level: "silent",
    bindings: { component: "slack-client-test" },
  });
};

describe("SlackClient", () => {
  it("posts messages via chat.postMessage with icon_emoji and parses ts", async () => {
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      expect(input).toBe("https://slack.com/api/chat.postMessage");
      expect(init?.method).toBe("POST");
      const sent = JSON.parse(String(init?.body)) as { icon_emoji?: string };
      expect(sent.icon_emoji).toBe(":si-daddari:");
      return new Response(JSON.stringify({ ok: true, ts: "1700000000.000200" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: fetchMock,
      logger: createSilentLogger(),
    });

    const result = await client.postMessage({
      channel: "C12345",
      text: "Hello Slack",
    });

    expect(result).toEqual({ ok: true, ts: "1700000000.000200", dryRun: false });
  });

  it("supports custom username and icon_emoji overrides per bot", async () => {
    let sentBody: { username?: string; icon_emoji?: string } | undefined;
    const fetchMock: typeof fetch = vi.fn(async (_input, init) => {
      sentBody = JSON.parse(String(init?.body)) as { username?: string; icon_emoji?: string };
      return new Response(JSON.stringify({ ok: true, ts: "1700000000.000300" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: fetchMock,
      logger: createSilentLogger(),
    });

    await client.postMessage({
      channel: "C12345",
      username: "Ebin Store",
      icon_emoji: ":epic-games-bot:",
      text: "Free game",
    });

    expect(sentBody?.username).toBe("Ebin Store");
    expect(sentBody?.icon_emoji).toBe(":epic-games-bot:");
  });

  it("posts deferred command responses via respondToUrl and respects dryRun", async () => {
    const fetchMock: typeof fetch = vi.fn(async () => new Response("ok", { status: 200 }));

    const dryClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: true,
      fetchFn: fetchMock,
      logger: createSilentLogger(),
    });
    await dryClient.respondToUrl("https://hooks.slack.com/commands/1/2/3", {
      response_type: "ephemeral",
      text: "dry run reply",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const liveClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: fetchMock,
      logger: createSilentLogger(),
    });
    await liveClient.respondToUrl("https://hooks.slack.com/commands/1/2/3", {
      response_type: "in_channel",
      text: "live reply",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lists custom emojis and throws SlackApiError on Slack error responses", async () => {
    const okFetch: typeof fetch = vi.fn(async (input) => {
      expect(input).toBe("https://slack.com/api/emoji.list");
      return new Response(
        JSON.stringify({
          ok: true,
          emoji: { varhasormi: "https://emoji.slack-edge.com/T123/varhasormi/1.gif" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: okFetch,
      logger: createSilentLogger(),
    });

    const emojis = await client.listCustomEmojis();
    expect(emojis).toEqual({
      varhasormi: "https://emoji.slack-edge.com/T123/varhasormi/1.gif",
    });

    const errorClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: async () => {
        return new Response(JSON.stringify({ ok: false, error: "missing_scope" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
      logger: createSilentLogger(),
    });

    await expect(errorClient.listCustomEmojis()).rejects.toMatchObject({
      name: "SlackApiError",
      method: "emoji.list",
      errorCode: "missing_scope",
    });
  });

  it("uploads files via external upload flow, respects dryRun, and opens DMs", async () => {
    const dryFetch = vi.fn<typeof fetch>();
    const dryClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: true,
      fetchFn: dryFetch,
      logger: createSilentLogger(),
    });

    expect(await dryClient.openDirectMessage("U123")).toBe("D_DRY_RUN");
    expect(
      await dryClient.uploadFile({
        channelId: "C123",
        filename: "test.gif",
        title: "test",
        contentType: "image/gif",
        bytes: new Uint8Array([1, 2, 3]),
      }),
    ).toEqual({ ok: true, dryRun: true });
    expect(dryFetch).not.toHaveBeenCalled();

    const errorClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.endsWith("files.getUploadURLExternal")) {
          return new Response(
            JSON.stringify({
              ok: true,
              upload_url: "https://files.slack.com/upload/v1/abc",
              file_id: "F123",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://files.slack.com/upload/v1/abc") {
          return new Response("ok", { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false, error: "not_in_channel" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
      logger: createSilentLogger(),
    });

    await expect(
      errorClient.uploadFile({
        channelId: "C123",
        filename: "test.gif",
        title: "test",
        contentType: "image/gif",
        bytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toBeInstanceOf(SlackApiError);
  });

  it("fetches exact messages via conversations.history and posts thread/ephemeral replies", async () => {
    const sentPayloads: Array<{ url: string; body?: unknown }> = [];
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://slack.com/api/conversations.history?")) {
        return new Response(
          JSON.stringify({
            ok: true,
            messages: [
              {
                ts: "1700000000.000500",
                text: "Testiviesti",
                files: [
                  {
                    id: "F1",
                    mimetype: "image/png",
                    thumb_1024: "https://files.slack.com/files-tmb/T1/img_1024.png",
                  },
                ],
              },
              { ts: "1700000000.000400", bot_id: "B_SI", text: "Faktantarkistus — Epätotta" },
              { ts: "1700000000.000300", user: "U1", text: "Alkuperäinen viesti" },
              { ts: "1700000000.000200", user: "U3", text: "   " },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      sentPayloads.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ ok: true, ts: "1700000000.000501" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: fetchMock,
      logger: createSilentLogger(),
    });

    const withContext = await client.fetchMessageWithContext("C123", "1700000000.000500", 6);
    expect(withContext?.message.text).toBe("Testiviesti");
    expect(withContext?.message.files).toHaveLength(1);
    expect(withContext?.contextMessages.map((msg) => msg.ts)).toEqual([
      "1700000000.000300",
      "1700000000.000400",
    ]);

    const missing = await client.fetchMessageWithContext("C123", "1700000000.999999", 0);
    expect(missing).toBeNull();

    await client.postMessage({
      channel: "C123",
      thread_ts: "1700000000.000500",
      reply_broadcast: true,
      text: "Vastaus ketjuun",
    });
    await client.postEphemeral({
      channel: "C123",
      user: "U123",
      text: "Virheilmoitus",
    });

    expect(sentPayloads).toHaveLength(2);
    expect(sentPayloads[0]?.body).toMatchObject({
      channel: "C123",
      thread_ts: "1700000000.000500",
      reply_broadcast: true,
    });
    expect(sentPayloads[1]?.url).toBe("https://slack.com/api/chat.postEphemeral");

    const permalinkClient = new SlackClient({
      botToken: "xoxb-secret",
      iconEmoji: ":si-daddari:",
      dryRun: false,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            permalink: "https://apinasaari.slack.com/archives/C123/p1700000000000500",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      logger: createSilentLogger(),
    });
    expect(await permalinkClient.getPermalink("C123", "1700000000.000500")).toBe(
      "https://apinasaari.slack.com/archives/C123/p1700000000000500",
    );
  });
});
