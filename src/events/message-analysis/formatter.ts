import type { KnownBlock } from "@slack/types";
import { escapeSlackMrkdwn } from "../../lib/text";
import { dividerBlock, joinMetaParts, metaContextBlock, sectionBlock } from "../../slack/blocks";
import { CATEGORY_LABEL_BY_KEY, type MessageCategoryKey } from "./categories";
import type { FactCheckResult, FactCheckVerdict } from "./models";

const VERDICT_LABELS: Readonly<Record<FactCheckVerdict, string>> = {
  totta: "Totta",
  enimmakseen_totta: "Enimmäkseen totta",
  sekoitus: "Sekoitus",
  harhaanjohtava: "Harhaanjohtava",
  enimmakseen_epatotta: "Enimmäkseen epätotta",
  epatotta: "Epätotta",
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
      const pills = joinMetaParts(labels.map((label) => `\`${escapeSlackMrkdwn(label)}\``));
      blocks.push(sectionBlock(`*Luokittelu:* ${pills}`));
      plainSections.push(`Luokittelu: ${labels.join(", ")}`);
    }

    if (blocks.length === 0) {
      const emptyMessage = "Ei erityisiä luokituksia tai tarkistettavia faktaväitteitä.";
      blocks.push(sectionBlock(emptyMessage));
      plainSections.push(emptyMessage);
    }

    const permalinkLink = params.originalPermalink
      ? `<${params.originalPermalink}|Alkuperäinen viesti>`
      : undefined;
    blocks.push(metaContextBlock([permalinkLink, `Pyytäjä: <@${params.requestedByUserId}>`]));

    return {
      text: plainSections.join("\n"),
      blocks,
    };
  }

  private formatFactCheck(factCheck: FactCheckResult): {
    readonly mrkdwn: string;
    readonly plain: string;
  } {
    const label = VERDICT_LABELS[factCheck.verdict];
    const claimPrefix = factCheck.isImplicit ? "Väite (implisiittinen):" : "Väite:";
    const mrkdwnParagraphs = [
      `*Faktantarkistus — ${label}*`,
      `> *${claimPrefix}* ${escapeSlackMrkdwn(factCheck.claim)}`,
      `*Arvio:* ${escapeSlackMrkdwn(factCheck.explanation)}`,
    ];
    const plainLines = [
      `Faktantarkistus — ${label} (${claimPrefix} ${factCheck.claim})`,
      factCheck.explanation,
    ];

    if (factCheck.sources.length > 0) {
      const links = joinMetaParts(
        factCheck.sources.map(
          (source) =>
            `<${source.url}|${escapeSlackMrkdwn(source.title)} (${escapeSlackMrkdwn(source.sourceLabel)})>`,
        ),
      );
      mrkdwnParagraphs.push(`*Lähteet:* ${links}`);
      plainLines.push(`Lähteet: ${factCheck.sources.map((source) => source.url).join(", ")}`);
    }

    return {
      mrkdwn: mrkdwnParagraphs.join("\n\n"),
      plain: plainLines.join("\n"),
    };
  }
}
