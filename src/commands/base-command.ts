import type { SlackCommandResponse } from "../slack/blocks";
import type { CommandContext } from "./types";

export abstract class BaseSlashCommand {
  public abstract readonly command: string;
  public abstract readonly description: string;

  public abstract handle(ctx: CommandContext): Promise<SlackCommandResponse>;
}
