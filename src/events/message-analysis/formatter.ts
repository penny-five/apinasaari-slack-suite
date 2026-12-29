import type { KnownBlock } from "@slack/types";
import { escapeSlackMrkdwn } from "../../lib/text";
import { contextBlock, dividerBlock, sectionBlock } from "../../slack/blocks";
import { CATEGORY_LABEL_BY_KEY, type MessageCategoryKey } from "./categories";
import type { FactCheckResult, FactCheckVerdict } from "./fact-checker";

const VERDICT_LABELS: Readonly<Record<FactCheckVerdict, string>> = {
  totta: "Totta",
  osittain_totta: "Osittain totta",
  harhaanjohtava: "Harhaanjohtava",
  epatotta: "Epätosi",
  ei_vahvistettavissa: "Ei vahvistettavissa",
};

interface FormattedMessageAnalysis {
  readonly text: string;
  readonly blocks: readonly KnownBlock[];
}

export class MessageAnalysisFormatter {
  public format(params: {
    readonly categories: readonly MessageCategoryKey[];
    readonly factCheck: FactCheckResult | null;
    readonly requestedByUserId: string;
    readonly originalPermalink: string | null;
  }): FormattedMessageAnalysis {
    const blocks: KnownBlock[] = [];
    const plainSections: string[] = [];

    if (params.factCheck !== null) {
      const factCheckSection = this.formatFactCheck(params.factCheck);
      blocks.push(sectionBlock(factCheckSection.mrkdwn));
      plainSections.push(factCheckSection.plain);
    }

    if (params.categories.length > 0) {
      if (blocks.length > 0) {
        blocks.push(dividerBlock());
      }
      const labels = params.categories.map((key) => CATEGORY_LABEL_BY_KEY[key]);
      const pills = labels.map((label) => `\`${escapeSlackMrkdwn(label)}\``).join(" · ");
      blocks.push(sectionBlock(`*Luokittelu:* ${pills}`));
      plainSections.push(`Luokittelu: ${labels.join(", ")}`);
    }

    if (blocks.length === 0) {
      const emptyMessage = "Ei erityisiä luokituksia tai tarkistettavia faktaväitteitä.";
      blocks.push(sectionBlock(emptyMessage));
      plainSections.push(emptyMessage);
    }

    blocks.push(
      contextBlock(this.formatFooter(params.originalPermalink, params.requestedByUserId)),
    );

    return {
      text: plainSections.join("\n"),
      blocks,
    };
  }

  private formatFactCheck(factCheck: FactCheckResult): {
    readonly mrkdwn: string;
    readonly plain: string;
  } {
    const verdictLabel = VERDICT_LABELS[factCheck.verdict];
    const mrkdwnLines = [
      `*Faktantarkistus:* \`${verdictLabel}\``,
      `> ${escapeSlackMrkdwn(factCheck.claim)}`,
      escapeSlackMrkdwn(factCheck.explanation),
    ];
    const plainLines = [
      `Faktantarkistus (${verdictLabel}): ${factCheck.claim}`,
      factCheck.explanation,
    ];

    if (factCheck.sources.length > 0) {
      const links = factCheck.sources
        .map((source) => `<${source.url}|${escapeSlackMrkdwn(source.title)} (Wikipedia)>`)
        .join(" · ");
      mrkdwnLines.push(`Lähteet: ${links}`);
      plainLines.push(`Lähteet: ${factCheck.sources.map((source) => source.url).join(", ")}`);
    }

    return {
      mrkdwn: mrkdwnLines.join("\n"),
      plain: plainLines.join("\n"),
    };
  }

  private formatFooter(permalink: string | null, requestedByUserId: string): string {
    const requester = `Pyytäjä: <@${requestedByUserId}>`;
    if (!permalink) {
      return requester;
    }
    return `<${permalink}|Alkuperäinen viesti> | ${requester}`;
  }
}
