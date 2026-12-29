import type { KnownBlock } from "@slack/types";
import { escapeSlackMrkdwn } from "../../lib/text";
import { contextBlock, dividerBlock, sectionBlock } from "../../slack/blocks";
import { CATEGORY_LABEL_BY_KEY, type MessageCategoryKey } from "./categories";
import type { FactCheckResult, FactCheckVerdict } from "./fact-checker";

interface VerdictPresentation {
  readonly emoji: string;
  readonly label: string;
}

const VERDICT_PRESENTATION: Readonly<Record<FactCheckVerdict, VerdictPresentation>> = {
  totta: { emoji: ":white_check_mark:", label: "Totta" },
  enimmakseen_totta: { emoji: ":large_green_circle:", label: "Enimmäkseen totta" },
  sekoitus: { emoji: ":scales:", label: "Sekoitus" },
  harhaanjohtava: { emoji: ":warning:", label: "Harhaanjohtava" },
  enimmakseen_epatotta: { emoji: ":large_orange_circle:", label: "Enimmäkseen epätosi" },
  epatotta: { emoji: ":x:", label: "Epätosi" },
  ei_vahvistettavissa: { emoji: ":grey_question:", label: "Ei vahvistettavissa" },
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
    const presentation = VERDICT_PRESENTATION[factCheck.verdict];
    const mrkdwnParagraphs = [
      `${presentation.emoji} *Faktantarkistus — ${presentation.label}*`,
      `> *Väite:* ${escapeSlackMrkdwn(factCheck.claim)}`,
      `*Arvio:* ${escapeSlackMrkdwn(factCheck.explanation)}`,
    ];
    const plainLines = [
      `Faktantarkistus (${presentation.label}): ${factCheck.claim}`,
      factCheck.explanation,
    ];

    if (factCheck.sources.length > 0) {
      const links = factCheck.sources
        .map(
          (source) =>
            `<${source.url}|${escapeSlackMrkdwn(source.title)} (${escapeSlackMrkdwn(source.sourceLabel)})>`,
        )
        .join(" · ");
      mrkdwnParagraphs.push(`*Lähteet:* ${links}`);
      plainLines.push(`Lähteet: ${factCheck.sources.map((source) => source.url).join(", ")}`);
    }

    return {
      mrkdwn: mrkdwnParagraphs.join("\n\n"),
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
