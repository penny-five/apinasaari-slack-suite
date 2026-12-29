import { describe, expect, it } from "vitest";
import { EmojiResolver } from "./emoji-resolver";
import { EmojiAnimationUserError } from "./errors";

describe("EmojiResolver", () => {
  it("normalizes emoji names with or without colons, supports Finnish letters, and rejects invalid inputs", () => {
    expect(EmojiResolver.parseEmojiName(":VarhaSormi:")).toBe("varhasormi");
    expect(EmojiResolver.parseEmojiName("party_parrot-1")).toBe("party_parrot-1");
    expect(EmojiResolver.parseEmojiName(":setä_arkadia:")).toBe("setä_arkadia");
    expect(EmojiResolver.parseEmojiName(`:seta\u0308_arkadia:`)).toBe("setä_arkadia");
    expect(() => EmojiResolver.parseEmojiName("::")).toThrow(EmojiAnimationUserError);
    expect(() => EmojiResolver.parseEmojiName("two words")).toThrow(EmojiAnimationUserError);
    expect(() => EmojiResolver.parseEmojiName("🖕")).toThrow(EmojiAnimationUserError);
  });

  it("resolves alias chains, Unicode emoji names, and rejects missing emojis, cycles, and disallowed URLs", () => {
    const emojiMap = {
      varhasormi: "https://emoji.slack-edge.com/T123/varhasormi/abc.gif",
      setä_arkadia: "https://emoji.slack-edge.com/T123/set%C3%A4_arkadia/abc.png",
      sormi: "alias:varhasormi",
      sormi2: "alias:sormi",
      loop_a: "alias:loop_b",
      loop_b: "alias:loop_a",
      evil: "https://example.com/emoji.png",
    };

    expect(EmojiResolver.resolveUrl("sormi2", emojiMap)).toEqual({
      resolvedName: "varhasormi",
      url: "https://emoji.slack-edge.com/T123/varhasormi/abc.gif",
    });

    expect(EmojiResolver.resolveUrl("setä_arkadia", emojiMap)).toEqual({
      resolvedName: "setä_arkadia",
      url: "https://emoji.slack-edge.com/T123/set%C3%A4_arkadia/abc.png",
    });

    expect(() => EmojiResolver.resolveUrl("missing", emojiMap)).toThrow(EmojiAnimationUserError);
    expect(() => EmojiResolver.resolveUrl("loop_a", emojiMap)).toThrow(EmojiAnimationUserError);
    expect(() => EmojiResolver.resolveUrl("evil", emojiMap)).toThrow(EmojiAnimationUserError);
  });

  it("rejects oversized image downloads", async () => {
    const mockFetch: typeof fetch = async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "Content-Length": String(10 * 1024 * 1024) },
      });
    };

    const resolver = new EmojiResolver(mockFetch);
    await expect(
      resolver.fetchImageBytes("https://emoji.slack-edge.com/T123/big/big.png"),
    ).rejects.toThrow(EmojiAnimationUserError);
  });
});
