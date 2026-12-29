import { escapeSlackMrkdwn, truncateText } from "../../lib/text";
import { formatFinnishDateTime, instantFromIso } from "../../lib/time";
import {
  headerBlock,
  joinMetaParts,
  metaContextBlock,
  type SlackMessagePayload,
  sectionBlock,
  sectionWithImageBlock,
  urlButtonActionsBlock,
} from "../../slack/blocks";
import type { EpicFreeOffer } from "./client";

export class EpicMessageFormatter {
  private readonly timeZone: string;
  private readonly username = "Ebin Store";
  private readonly iconEmoji = ":epic-games-bot:";
  private readonly maxHeaderLength = 150;
  private readonly maxDescriptionLength = 300;

  public constructor(timeZone: string) {
    this.timeZone = timeZone;
  }

  public format(channelId: string, offer: EpicFreeOffer): SlackMessagePayload {
    const promoEndLabel = formatFinnishDateTime(instantFromIso(offer.promoEnd), this.timeZone);
    const bodyMrkdwn = this.buildBodyMrkdwn(offer);
    const bodySection = EpicMessageFormatter.buildBodySection(bodyMrkdwn, offer);

    return {
      channel: channelId,
      username: this.username,
      icon_emoji: this.iconEmoji,
      text: `Uusi ilmainen peli Epic Storessa: ${offer.title}`,
      unfurl_links: false,
      unfurl_media: false,
      blocks: [
        metaContextBlock(["Uusi ilmainen peli Epic Storessa", `Voimassa ${promoEndLabel} asti`]),
        headerBlock(truncateText(offer.title, this.maxHeaderLength)),
        bodySection,
        urlButtonActionsBlock("Lunasta Epic Storessa", offer.storeUrl, "epic_open_store"),
      ],
    };
  }

  private buildBodyMrkdwn(offer: EpicFreeOffer): string {
    const metaLine = EpicMessageFormatter.buildMetadataLine(offer);
    if (!offer.description) {
      return metaLine;
    }

    const descriptionText = escapeSlackMrkdwn(
      truncateText(offer.description, this.maxDescriptionLength),
    );
    return `${metaLine}\n\n${descriptionText}`;
  }

  private static buildBodySection(bodyMrkdwn: string, offer: EpicFreeOffer) {
    if (offer.imageUrl) {
      return sectionWithImageBlock(bodyMrkdwn, offer.imageUrl, offer.title);
    }

    return sectionBlock(bodyMrkdwn);
  }

  private static buildPriceText(originalPriceLabel: string | undefined): string {
    if (originalPriceLabel) {
      return `~${escapeSlackMrkdwn(originalPriceLabel)}~ *ILMANEN*`;
    }

    return "*ILMANEN*";
  }

  private static buildMetadataLine(offer: EpicFreeOffer): string {
    const priceText = EpicMessageFormatter.buildPriceText(offer.originalPriceLabel);
    const seller = offer.seller ? escapeSlackMrkdwn(offer.seller) : undefined;
    return joinMetaParts([priceText, seller]);
  }
}
