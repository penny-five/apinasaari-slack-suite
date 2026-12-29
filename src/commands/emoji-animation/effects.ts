import type { BaseEmojiGifGenerator } from "./generators/base-generator";
import { BounceGenerator } from "./generators/bounce-generator";
import { VinceGenerator } from "./generators/vince-generator";

export interface EmojiAnimationEffect {
  /** `/si <subcommand> :emoji:` name, also used in logs. */
  readonly subcommand: string;
  readonly generator: BaseEmojiGifGenerator;
  readonly filenameSuffix: string;
  /** Capitalized adjective used in file titles and upload comments, e.g. "Pomppiva". */
  readonly titleAdjective: string;
  /** Lowercase nominative adjective used mid-sentence, e.g. "pomppiva". */
  readonly adjective: string;
  /** Lowercase partitive adjective used in the progress message, e.g. "pomppivaa". */
  readonly adjectivePartitive: string;
  /** Subject of the failure message, e.g. "Pomputuksen luonti". */
  readonly failureSubject: string;
  /** Short description for `/si help`. */
  readonly helpDescription: string;
}

export const createPomputinEffect = (): EmojiAnimationEffect => {
  return {
    subcommand: "pomputin",
    generator: new BounceGenerator(),
    filenameSuffix: "pomppu",
    titleAdjective: "Pomppiva",
    adjective: "pomppiva",
    adjectivePartitive: "pomppivaa",
    failureSubject: "Pomputuksen luonti",
    helpDescription: "luo pomppiva GIF-versio olemassa olevasta emojista",
  };
};

export const createVinceEffect = (): EmojiAnimationEffect => {
  return {
    subcommand: "vince",
    generator: new VinceGenerator(),
    filenameSuffix: "vince",
    titleAdjective: "Vince-approksimoitu",
    adjective: "vince-approksimoitu",
    adjectivePartitive: "vince-approksimoitua",
    failureSubject: "Vince-approksimoidun version luonti",
    helpDescription:
      "luo vince-approksimoitu GIF-versio olemassa olevasta emojista (kaatuu Vince McMahonin tapaan)",
  };
};
