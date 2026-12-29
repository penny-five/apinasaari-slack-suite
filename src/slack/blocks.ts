type SlackTextObject =
  | {
      readonly type: "plain_text";
      readonly text: string;
      readonly emoji?: boolean;
    }
  | {
      readonly type: "mrkdwn";
      readonly text: string;
    };

type SlackBlock =
  | {
      readonly type: "header";
      readonly text: {
        readonly type: "plain_text";
        readonly text: string;
        readonly emoji?: boolean;
      };
    }
  | {
      readonly type: "section";
      readonly text: SlackTextObject;
    }
  | {
      readonly type: "context";
      readonly elements: readonly SlackTextObject[];
    }
  | {
      readonly type: "divider";
    };

export interface SlackMessagePayload {
  readonly channel: string;
  readonly text: string;
  readonly icon_emoji?: string;
  readonly blocks?: readonly SlackBlock[];
  readonly unfurl_links?: boolean;
  readonly unfurl_media?: boolean;
}

export interface SlackCommandResponse {
  readonly response_type?: "ephemeral" | "in_channel";
  readonly text: string;
  readonly blocks?: readonly SlackBlock[];
}

const headerBlock = (text: string): SlackBlock => {
  return {
    type: "header",
    text: {
      type: "plain_text",
      text,
      emoji: true,
    },
  };
};

export const sectionBlock = (mrkdwn: string): SlackBlock => {
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: mrkdwn,
    },
  };
};

export const contextBlock = (mrkdwn: string): SlackBlock => {
  return {
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: mrkdwn,
      },
    ],
  };
};

export const buildJobFailureBlocks = (params: {
  readonly appEnv: string;
  readonly jobId: string;
  readonly errorMessage: string;
  readonly timestamp: string;
}): readonly SlackBlock[] => {
  return [
    headerBlock(`Job failed: ${params.jobId}`),
    sectionBlock(`\`\`\`${params.errorMessage}\`\`\``),
    contextBlock(`env: *${params.appEnv}* | at: ${params.timestamp}`),
  ];
};

export const buildJobRecoveryBlocks = (params: {
  readonly appEnv: string;
  readonly jobId: string;
  readonly timestamp: string;
}): readonly SlackBlock[] => {
  return [
    headerBlock(`Job recovered: ${params.jobId}`),
    sectionBlock(`Scheduled job \`${params.jobId}\` completed successfully again.`),
    contextBlock(`env: *${params.appEnv}* | at: ${params.timestamp}`),
  ];
};
