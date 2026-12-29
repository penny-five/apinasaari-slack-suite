import type { KnownBlock } from "@slack/types";
import { escapeSlackMrkdwn } from "../../lib/text";
import { contextBlock, headerBlock, sectionBlock } from "../../slack/blocks";
import type { MessageAnalysisResult, MetricAssessment } from "./analyzer";

interface MetricDescriptor {
  readonly key: keyof MessageAnalysisResult;
  readonly label: string;
}

const METRIC_DESCRIPTORS: readonly MetricDescriptor[] = [
  { key: "hateSpeech", label: "Vihapuheindeksi" },
  { key: "homoeroticism", label: "Homoerotiikkaindeksi" },
  { key: "masculinity", label: "Maskuliinisuusindeksi" },
  { key: "autismSpectrum", label: "Autismikirjoindeksi" },
  { key: "ableism", label: "Ableismi-indeksi" },
];

interface FormattedMessageAnalysis {
  readonly text: string;
  readonly blocks: readonly KnownBlock[];
}

export class MessageAnalysisFormatter {
  public format(params: {
    readonly result: MessageAnalysisResult;
    readonly requestedByUserId: string;
    readonly modelName: string;
  }): FormattedMessageAnalysis {
    const shortModelName = this.formatModelLabel(params.modelName);
    const mrkdwnSections = METRIC_DESCRIPTORS.map((descriptor) => {
      const assessment: MetricAssessment = params.result[descriptor.key];
      return `*${descriptor.label}*  \`${assessment.score} / 10\`\n${escapeSlackMrkdwn(assessment.reason)}`;
    });

    const plainLines = METRIC_DESCRIPTORS.map((descriptor) => {
      const assessment: MetricAssessment = params.result[descriptor.key];
      return `${descriptor.label}: ${assessment.score}/10 — ${assessment.reason}`;
    });

    return {
      text: `Viestianalyysiraportti\n${plainLines.join("\n")}`,
      blocks: [
        headerBlock("Viestianalyysiraportti"),
        sectionBlock(mrkdwnSections.join("\n\n")),
        contextBlock(
          `Malli: ${escapeSlackMrkdwn(shortModelName)} | Analyysin pyysi <@${params.requestedByUserId}>`,
        ),
      ],
    };
  }

  private formatModelLabel(modelName: string): string {
    const segments = modelName.split("/");
    return segments[segments.length - 1] ?? modelName;
  }
}
