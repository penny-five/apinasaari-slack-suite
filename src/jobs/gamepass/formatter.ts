import { escapeSlackMrkdwn, truncateText } from "../../lib/text";
import {
  contextBlock,
  headerBlock,
  joinMetaParts,
  type SlackMessagePayload,
  sectionBlock,
  sectionWithImageBlock,
  urlButtonActionsBlock,
} from "../../slack/blocks";
import type { GamepassGame } from "./client";

export class GamepassMessageFormatter {
  private readonly username = "Game Bass";
  private readonly iconEmoji = ":game-pass-bot:";
  private readonly maxHeaderLength = 150;
  private readonly maxDescriptionLength = 300;

  public format(channelId: string, game: GamepassGame): SlackMessagePayload {
    const bodyMrkdwn = this.buildBodyMrkdwn(game);
    const bodySection = GamepassMessageFormatter.buildBodySection(bodyMrkdwn, game);

    return {
      channel: channelId,
      username: this.username,
      icon_emoji: this.iconEmoji,
      text: `Uusi peli PC Game Passissa: ${game.title}`,
      unfurl_links: false,
      unfurl_media: false,
      blocks: [
        contextBlock("Uusi peli PC Game Passissa"),
        headerBlock(truncateText(game.title, this.maxHeaderLength)),
        bodySection,
        urlButtonActionsBlock("Avaa Xbox Storessa", game.storeUrl, "gamepass_open_store"),
      ],
    };
  }

  private buildBodyMrkdwn(game: GamepassGame): string {
    const metaLine = GamepassMessageFormatter.buildMetadataLine(game);
    const descriptionText = this.formatDescription(game.description);

    if (metaLine && descriptionText) {
      return `${metaLine}\n\n${descriptionText}`;
    }

    return metaLine ?? descriptionText ?? escapeSlackMrkdwn(game.title);
  }

  private formatDescription(description: string | undefined): string | undefined {
    if (!description) {
      return undefined;
    }

    return escapeSlackMrkdwn(truncateText(description, this.maxDescriptionLength));
  }

  private static buildBodySection(bodyMrkdwn: string, game: GamepassGame) {
    if (game.imageUrl) {
      return sectionWithImageBlock(bodyMrkdwn, game.imageUrl, game.title);
    }

    return sectionBlock(bodyMrkdwn);
  }

  private static buildMetadataLine(game: GamepassGame): string | undefined {
    const developer = game.developer ? escapeSlackMrkdwn(game.developer) : undefined;
    const categories =
      game.categories.length > 0 ? escapeSlackMrkdwn(game.categories.join(", ")) : undefined;
    const joined = joinMetaParts([developer, categories]);

    if (joined.length === 0) {
      return undefined;
    }

    return joined;
  }
}
