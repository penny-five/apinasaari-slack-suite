import type { BaseEmojiGifGenerator } from "./generators/base-generator";
import { BounceGenerator } from "./generators/bounce-generator";
import { IntensifyGenerator } from "./generators/intensify-generator";
import { PartyGenerator } from "./generators/party-generator";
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
    adjective: "Vince-approksimoitu",
    adjectivePartitive: "Vince-approksimoitua",
    failureSubject: "Vince-approksimoidun version luonti",
    helpDescription:
      "luo Vince-approksimoitu GIF-versio olemassa olevasta emojista (kaatuu Vince McMahonin tapaan)",
  };
};

export const createPartytinEffect = (): EmojiAnimationEffect => {
  return {
    subcommand: "partytin",
    generator: new PartyGenerator(),
    filenameSuffix: "party",
    titleAdjective: "Bilettävä",
    adjective: "bilettävä",
    adjectivePartitive: "bilettävää",
    failureSubject: "Bileversion luonti",
    helpDescription: "luo bilettävä sateenkaari-GIF-versio olemassa olevasta emojista",
  };
};

export const createLiipaistuminenEffect = (): EmojiAnimationEffect => {
  return {
    subcommand: "liipaistuminen",
    generator: new IntensifyGenerator(),
    filenameSuffix: "liipaistunut",
    titleAdjective: "Liipaistunut",
    adjective: "liipaistunut",
    adjectivePartitive: "liipaistunutta",
    failureSubject: "Liipaistuneen version luonti",
    helpDescription: "luo liipaistunut ja tärisevä GIF-versio olemassa olevasta emojista",
  };
};
