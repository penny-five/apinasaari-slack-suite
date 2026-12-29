import { describe, expect, it, vi } from "vitest";
import { SlackFileDownloader } from "./file-downloader";

describe("SlackFileDownloader", () => {
  it("downloads Slack-hosted files with Bearer auth and drops auth on external redirects", async () => {
    const authHeaders: Array<{ url: string; auth: string | null }> = [];
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      authHeaders.push({ url, auth: headers.get("authorization") });

      if (url === "https://files.slack.com/files-pri/T1-F1/photo.png") {
        return new Response(null, {
          status: 302,
          headers: { location: "https://cdn.example.com/signed-photo.png" },
        });
      }

      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png; charset=binary" },
      });
    });

    const downloader = new SlackFileDownloader({
      botToken: "xoxb-secret",
      fetchFn: fetchMock,
    });

    const file = await downloader.download(
      "https://files.slack.com/files-pri/T1-F1/photo.png",
      1024,
    );
    expect(file.mimeType).toBe("image/png");
    expect(Array.from(file.bytes)).toEqual([137, 80, 78, 71]);
    expect(authHeaders).toEqual([
      { url: "https://files.slack.com/files-pri/T1-F1/photo.png", auth: "Bearer xoxb-secret" },
      { url: "https://cdn.example.com/signed-photo.png", auth: null },
    ]);
  });

  it("rejects untrusted hosts and files exceeding maxBytes", async () => {
    const fetchMock: typeof fetch = vi.fn(async () => {
      return new Response(new Uint8Array(64), {
        status: 200,
        headers: { "Content-Type": "image/jpeg", "Content-Length": "64" },
      });
    });

    const downloader = new SlackFileDownloader({
      botToken: "xoxb-secret",
      fetchFn: fetchMock,
    });

    await expect(downloader.download("https://evil.example.com/photo.jpg", 1024)).rejects.toThrow(
      "untrusted host",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      downloader.download("https://files.slack.com/files-pri/T1-F1/large.jpg", 16),
    ).rejects.toThrow("exceeds max size");
  });
});
