import { extractChatCompletionContent } from "../../lib/ai";
import { type MessageAnalysisImage, VISION_MODEL } from "./models";

const MAX_COMPLETION_TOKENS = 512;

type UserContentPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image_url"; readonly image_url: { readonly url: string } };

const SYSTEM_PROMPT = [
  "Olet tarkka ja objektiivinen kuvantulkitsija faktantarkistuksen esikäsittelyä varten.",
  "Kuvaile liitetyt kuvat suomeksi mahdollisimman tarkasti ja neutraalisti.",
  "Säännöt:",
  "- Kirjaa kuvissa näkyvä teksti (otsikot, meemitekstit, kaaviot, numerot, päivämäärät, tilinimet) sanatarkasti.",
  "- Kuvaa lyhyesti, mitä kuvassa esitetään ja millainen sen sävy tai asiayhteys on.",
  "- Älä arvostele, moralisoi tai keksi tietoja, joita kuvassa ei näy.",
  "- Kirjoita tiivis, jäsennelty yhteenveto ilman huutomerkkejä tai emojeja.",
].join("\n");

export class VisionDescriber {
  public static readonly MODEL = VISION_MODEL;

  public async describe(
    ai: Ai,
    images: readonly MessageAnalysisImage[],
  ): Promise<string | undefined> {
    if (images.length === 0) {
      return undefined;
    }

    const parts: UserContentPart[] = [
      {
        type: "text",
        text: "Poimi kuvista kaikki näkyvä teksti ja kuvaile kuvien sisältö objektiivisesti faktantarkistusta varten.",
      },
    ];

    for (const image of images) {
      const base64 = Buffer.from(image.bytes).toString("base64");
      parts.push({
        type: "image_url",
        image_url: { url: `data:${image.mimeType};base64,${base64}` },
      });
    }

    const rawResult = await ai.run(VisionDescriber.MODEL, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: parts },
      ],
      max_completion_tokens: MAX_COMPLETION_TOKENS,
      temperature: 0.1,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });

    const content = extractChatCompletionContent(
      rawResult,
      "Workers AI returned an empty vision description response",
    );
    const cleaned = content.replace(/\s+/g, " ").trim();
    return cleaned.length > 0 ? cleaned : undefined;
  }
}
