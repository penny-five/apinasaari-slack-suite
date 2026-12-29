const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;
const MAX_QUESTION_LENGTH = 200;
const MAX_OPTION_LENGTH = 100;

const MULTI_FLAGS = new Set(["--multi", "--monivalinta"]);
const ANON_FLAGS = new Set(["--anon", "--anonyymi"]);

export interface ParsedPollInput {
  readonly question: string;
  readonly options: readonly string[];
  readonly allowMultiple: boolean;
  readonly isAnonymous: boolean;
}

type PollParseResult =
  | { readonly ok: true; readonly data: ParsedPollInput }
  | { readonly ok: false; readonly errorMessage: string };

export class PollInputParser {
  public static formatUsage(commandName = "/si"): string {
    return `Käyttö: \`${commandName} aanestys "Kysymys" "Vaihtoehto 1" "Vaihtoehto 2"\` tai \`${commandName} aanestys Kysymys | Vaihtoehto 1 | Vaihtoehto 2\`. Valinnaiset valitsimet: \`--monivalinta\` (\`--multi\`), \`--anonyymi\` (\`--anon\`).`;
  }

  public parse(rawArgs: string, commandName = "/si"): PollParseResult {
    const usageText = PollInputParser.formatUsage(commandName);
    const trimmed = rawArgs.trim();
    if (trimmed.length === 0) {
      return { ok: false, errorMessage: usageText };
    }

    const extracted = this.extractFlags(trimmed);
    const parts = this.splitParts(extracted.remainder);
    if (parts === null) {
      return {
        ok: false,
        errorMessage: `Virheellinen lainausmerkkien käyttö. ${usageText}`,
      };
    }

    return this.validateParts(parts, extracted.allowMultiple, extracted.isAnonymous, usageText);
  }

  private extractFlags(input: string): {
    readonly allowMultiple: boolean;
    readonly isAnonymous: boolean;
    readonly remainder: string;
  } {
    let allowMultiple = false;
    let isAnonymous = false;
    let remainder = input;

    // Extract leading or trailing flags outside quotes.
    const flagPattern = /(?:^|\s)(--(?:multi|monivalinta|anon|anonyymi))(?=\s|$)/gi;
    remainder = remainder.replace(flagPattern, (match, flag: string) => {
      const normalized = flag.toLowerCase();
      if (MULTI_FLAGS.has(normalized)) {
        allowMultiple = true;
        return " ";
      }
      if (ANON_FLAGS.has(normalized)) {
        isAnonymous = true;
        return " ";
      }
      return match;
    });

    return {
      allowMultiple,
      isAnonymous,
      remainder: remainder.trim(),
    };
  }

  private splitParts(input: string): readonly string[] | null {
    const normalizedQuotes = input.replace(/[“”„‟]/g, '"');
    if (normalizedQuotes.includes('"')) {
      return this.parseQuotedParts(normalizedQuotes);
    }

    if (normalizedQuotes.includes("|")) {
      return normalizedQuotes
        .split("|")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
    }

    return [normalizedQuotes].filter((part) => part.length > 0);
  }

  private parseQuotedParts(input: string): readonly string[] | null {
    const parts: string[] = [];
    let index = 0;

    while (index < input.length) {
      while (index < input.length && /\s/.test(input[index] ?? "")) {
        index += 1;
      }
      if (index >= input.length) {
        break;
      }
      if (input[index] !== '"') {
        return null;
      }

      const endQuote = input.indexOf('"', index + 1);
      if (endQuote === -1) {
        return null;
      }

      const segment = input.slice(index + 1, endQuote).trim();
      if (segment.length > 0) {
        parts.push(segment);
      }
      index = endQuote + 1;
    }

    return parts;
  }

  private validateParts(
    parts: readonly string[],
    allowMultiple: boolean,
    isAnonymous: boolean,
    usageText: string,
  ): PollParseResult {
    const question = parts[0];
    const options = parts.slice(1);

    if (!question || options.length < MIN_OPTIONS) {
      return {
        ok: false,
        errorMessage: `Anna kysymys ja vähintään ${MIN_OPTIONS} vaihtoehtoa. ${usageText}`,
      };
    }

    if (options.length > MAX_OPTIONS) {
      return {
        ok: false,
        errorMessage: `Äänestyksessä voi olla enintään ${MAX_OPTIONS} vaihtoehtoa.`,
      };
    }

    if (question.length > MAX_QUESTION_LENGTH) {
      return {
        ok: false,
        errorMessage: `Kysymys on liian pitkä (enintään ${MAX_QUESTION_LENGTH} merkkiä).`,
      };
    }

    const tooLongOption = options.find((option) => option.length > MAX_OPTION_LENGTH);
    if (tooLongOption !== undefined) {
      return {
        ok: false,
        errorMessage: `Vaihtoehto on liian pitkä (enintään ${MAX_OPTION_LENGTH} merkkiä).`,
      };
    }

    return {
      ok: true,
      data: {
        question,
        options,
        allowMultiple,
        isAnonymous,
      },
    };
  }
}
