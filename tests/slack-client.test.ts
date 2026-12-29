import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../src/lib/logger";
import { SlackClient } from "../src/slack/client";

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
});
