import { EmojiAnimationUserError } from "./errors";

const ALIAS_PREFIX = "alias:";
const MAX_ALIAS_DEPTH = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const VALID_EMOJI_NAME_PATTERN = /^[\p{L}\p{N}_+.-]+$/u;
const ALLOWED_EMOJI_HOST_SUFFIXES = [".slack-edge.com", ".slack.com", ".slack-imgs.com"] as const;

interface ResolvedEmoji {
  readonly resolvedName: string;
  readonly url: string;
}

export class EmojiResolver {
  private readonly fetchFn: typeof fetch;

  public constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn;
  }

  public static parseEmojiName(rawInput: string): string {
    const trimmed = rawInput.trim();
    const withoutColons =
      trimmed.startsWith(":") && trimmed.endsWith(":") && trimmed.length >= 3
        ? trimmed.slice(1, -1)
        : trimmed;
    const normalized = withoutColons.trim().normalize("NFC").toLowerCase();

    if (normalized.length === 0 || !VALID_EMOJI_NAME_PATTERN.test(normalized)) {
      throw new EmojiAnimationUserError(
        "Anna kelvollinen `#apinasaari`-emojin nimi, esim. `:varhasormi:`.",
      );
    }

    return normalized;
  }

  public static resolveUrl(
    emojiName: string,
    emojiMap: Readonly<Record<string, string>>,
  ): ResolvedEmoji {
    let current = emojiName.normalize("NFC").toLowerCase();
    const visited = new Set<string>();

    for (let depth = 0; depth < MAX_ALIAS_DEPTH; depth += 1) {
      if (visited.has(current)) {
        throw new EmojiAnimationUserError(`Emoji \`:${emojiName}:\` sisältää alias-silmukan.`);
      }
      visited.add(current);

      const entry = EmojiResolver.lookupEmojiEntry(current, emojiMap);
      if (entry === undefined) {
        throw new EmojiAnimationUserError(
          `Emojia \`:${emojiName}:\` ei löytynyt tästä Slack-työtilasta. Vain työtilaan lisätyt omat emojit ovat tuettuja.`,
        );
      }

      if (!entry.startsWith(ALIAS_PREFIX)) {
        return {
          resolvedName: current,
          url: EmojiResolver.assertValidEmojiUrl(entry),
        };
      }

      current = entry.slice(ALIAS_PREFIX.length).trim().normalize("NFC").toLowerCase();
    }

    throw new EmojiAnimationUserError(`Emoji \`:${emojiName}:\` alias-ketju on liian pitkä.`);
  }

  public async fetchImageBytes(url: string): Promise<Uint8Array> {
    const safeUrl = EmojiResolver.assertValidEmojiUrl(url);
    const response = await this.fetchFn(safeUrl, { method: "GET" });
    if (!response.ok) {
      throw new Error(`Emoji image fetch failed with HTTP ${response.status}`);
    }

    return EmojiResolver.readBodyWithLimit(response, MAX_IMAGE_BYTES);
  }

  private static isAllowedEmojiHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    for (const suffix of ALLOWED_EMOJI_HOST_SUFFIXES) {
      if (lower.endsWith(suffix) || lower === suffix.slice(1)) {
        return true;
      }
    }
    return false;
  }

  private static assertValidEmojiUrl(rawUrl: string): string {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new EmojiAnimationUserError("Emojin kuvaosoite on virheellinen.");
    }

    if (parsed.protocol !== "https:" || !EmojiResolver.isAllowedEmojiHost(parsed.hostname)) {
      throw new EmojiAnimationUserError("Emojin kuvaosoitetta ei voitu vahvistaa.");
    }

    return parsed.toString();
  }

  private static async readBodyWithLimit(
    response: Response,
    maxBytes: number,
  ): Promise<Uint8Array> {
    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader !== null) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        throw new EmojiAnimationUserError("Emojin lähdekuva on liian suuri käsiteltäväksi.");
      }
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new EmojiAnimationUserError("Emojin lähdekuva oli tyhjä.");
    }
    if (buffer.byteLength > maxBytes) {
      throw new EmojiAnimationUserError("Emojin lähdekuva on liian suuri käsiteltäväksi.");
    }

    return new Uint8Array(buffer);
  }

  private static lookupEmojiEntry(
    emojiName: string,
    emojiMap: Readonly<Record<string, string>>,
  ): string | undefined {
    const direct = emojiMap[emojiName];
    if (direct !== undefined) {
      return direct;
    }

    for (const [key, value] of Object.entries(emojiMap)) {
      if (key.normalize("NFC").toLowerCase() === emojiName) {
        return value;
      }
    }

    return undefined;
  }
}
