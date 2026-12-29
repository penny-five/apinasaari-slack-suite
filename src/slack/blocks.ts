import type {
  ActionsBlock,
  ContextBlock,
  DividerBlock,
  HeaderBlock,
  KnownBlock,
  SectionBlock,
} from "@slack/types";
import { truncateText } from "../lib/text";

const SLACK_HEADER_TEXT_MAX = 150;
const SLACK_BUTTON_TEXT_MAX = 75;
const SLACK_ACTION_ID_MAX = 255;
const SLACK_ALT_TEXT_MAX = 2000;
const SLACK_MRKDWN_TEXT_MAX = 3000;
const META_SEPARATOR = " · ";

const truncateMrkdwn = (input: string, maxLength: number): string => {
  if (input.length <= maxLength) {
    return input;
  }
  return `${input.slice(0, maxLength - 1).trimEnd()}…`;
};

export interface SlackMessagePayload {
  readonly channel: string;
  readonly thread_ts?: string;
  readonly reply_broadcast?: boolean;
  readonly text: string;
  readonly username?: string;
  readonly icon_emoji?: string;
  readonly blocks?: readonly KnownBlock[];
  readonly unfurl_links?: boolean;
  readonly unfurl_media?: boolean;
}

export interface SlackMessageUpdatePayload {
  readonly channel: string;
  readonly ts: string;
  readonly text: string;
  readonly blocks?: readonly KnownBlock[];
}

export interface SlackCommandResponse {
  readonly response_type?: "ephemeral" | "in_channel";
  readonly text: string;
  readonly blocks?: readonly KnownBlock[];
}

export const headerBlock = (text: string): HeaderBlock => {
  return {
    type: "header",
    text: {
      type: "plain_text",
      text: truncateText(text, SLACK_HEADER_TEXT_MAX),
      emoji: true,
    },
  };
};

export const sectionBlock = (mrkdwn: string): SectionBlock => {
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: truncateMrkdwn(mrkdwn, SLACK_MRKDWN_TEXT_MAX),
    },
  };
};

export const sectionWithImageBlock = (
  mrkdwn: string,
  imageUrl: string,
  altText: string,
): SectionBlock => {
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: truncateMrkdwn(mrkdwn, SLACK_MRKDWN_TEXT_MAX),
    },
    accessory: {
      type: "image",
      image_url: imageUrl,
      alt_text: truncateText(altText, SLACK_ALT_TEXT_MAX),
    },
  };
};

export const sectionWithButtonBlock = (params: {
  readonly mrkdwn: string;
  readonly buttonLabel: string;
  readonly actionId: string;
  readonly value: string;
}): SectionBlock => {
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: truncateMrkdwn(params.mrkdwn, SLACK_MRKDWN_TEXT_MAX),
    },
    accessory: {
      type: "button",
      text: {
        type: "plain_text",
        text: truncateText(params.buttonLabel, SLACK_BUTTON_TEXT_MAX),
        emoji: true,
      },
      action_id: params.actionId.slice(0, SLACK_ACTION_ID_MAX),
      value: params.value,
    },
  };
};

export const buttonActionsBlock = (params: {
  readonly label: string;
  readonly actionId: string;
  readonly value: string;
  readonly style?: "primary" | "danger";
}): ActionsBlock => {
  return {
    type: "actions",
    elements: [
      {
        type: "button",
        text: {
          type: "plain_text",
          text: truncateText(params.label, SLACK_BUTTON_TEXT_MAX),
          emoji: true,
        },
        action_id: params.actionId.slice(0, SLACK_ACTION_ID_MAX),
        value: params.value,
        ...(params.style !== undefined ? { style: params.style } : {}),
      },
    ],
  };
};

export const urlButtonActionsBlock = (
  label: string,
  url: string,
  actionId: string,
): ActionsBlock => {
  return {
    type: "actions",
    elements: [
      {
        type: "button",
        text: {
          type: "plain_text",
          text: truncateText(label, SLACK_BUTTON_TEXT_MAX),
          emoji: true,
        },
        url,
        action_id: actionId.slice(0, SLACK_ACTION_ID_MAX),
        style: "primary",
      },
    ],
  };
};

export const dividerBlock = (): DividerBlock => {
  return { type: "divider" };
};

export const joinMetaParts = (parts: readonly (string | undefined | null)[]): string => {
  const nonEmpty: string[] = [];
  for (const part of parts) {
    if (part !== undefined && part !== null && part.trim().length > 0) {
      nonEmpty.push(part);
    }
  }
  return nonEmpty.join(META_SEPARATOR);
};

export const contextBlock = (mrkdwn: string): ContextBlock => {
  return {
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: truncateMrkdwn(mrkdwn, SLACK_MRKDWN_TEXT_MAX),
      },
    ],
  };
};

export const metaContextBlock = (parts: readonly (string | undefined | null)[]): ContextBlock => {
  return contextBlock(joinMetaParts(parts));
};

export const buildJobFailureBlocks = (params: {
  readonly appEnv: string;
  readonly jobId: string;
  readonly errorMessage: string;
  readonly timestamp: string;
}): readonly KnownBlock[] => {
  const safeError = truncateMrkdwn(params.errorMessage, SLACK_MRKDWN_TEXT_MAX - 6);
  return [
    headerBlock(`Ajastettu työ epäonnistui: ${params.jobId}`),
    sectionBlock(`\`\`\`${safeError}\`\`\``),
    metaContextBlock([`Ympäristö: ${params.appEnv}`, `Aika: ${params.timestamp}`]),
  ];
};

export const buildJobRecoveryBlocks = (params: {
  readonly appEnv: string;
  readonly jobId: string;
  readonly timestamp: string;
}): readonly KnownBlock[] => {
  return [
    headerBlock(`Ajastettu työ palautui: ${params.jobId}`),
    sectionBlock(`Ajastettu työ \`${params.jobId}\` valmistui jälleen onnistuneesti.`),
    metaContextBlock([`Ympäristö: ${params.appEnv}`, `Aika: ${params.timestamp}`]),
  ];
};
