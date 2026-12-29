import type { JobRegistry } from "../jobs/registry";
import type { SlackCommandResponse } from "../slack/blocks";
import type { BaseSlashCommand } from "./base-command";
import { SiCommand } from "./si-command";
import type { CommandContext } from "./types";

export class CommandRegistry {
  private readonly commands: readonly BaseSlashCommand[];

  public constructor(commands: readonly BaseSlashCommand[]) {
    this.commands = commands;
  }

  public async dispatch(ctx: CommandContext): Promise<SlackCommandResponse> {
    const normalized = ctx.payload.command.trim().toLowerCase();
    const handler = this.commands.find(
      (entry) => entry.command === normalized || `${entry.command}-dev` === normalized,
    );

    if (!handler) {
      return {
        response_type: "ephemeral",
        text: `Tuntematon komento \`${ctx.payload.command}\`. Katso käytettävissä olevat komennot komennolla \`/si help\`.`,
      };
    }

    return handler.handle(ctx);
  }
}

export const createDefaultCommandRegistry = (jobRegistry: JobRegistry): CommandRegistry => {
  return new CommandRegistry([new SiCommand(jobRegistry)]);
};
