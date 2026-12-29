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
    const handler = this.commands.find((entry) => {
      return this.matchesCommand(entry.command, normalized);
    });

    if (!handler) {
      const helpCommand = normalized.startsWith("/dev-") ? "/dev-si help" : "/si help";
      return {
        response_type: "ephemeral",
        text: `Tuntematon komento \`${ctx.payload.command}\`. Katso käytettävissä olevat komennot komennolla \`${helpCommand}\`.`,
      };
    }

    return handler.handle(ctx);
  }

  private matchesCommand(registered: string, incoming: string): boolean {
    if (registered === incoming) {
      return true;
    }
    const bareName = registered.startsWith("/") ? registered.slice(1) : registered;
    return `/dev-${bareName}` === incoming;
  }
}

export const createDefaultCommandRegistry = (jobRegistry: JobRegistry): CommandRegistry => {
  return new CommandRegistry([new SiCommand(jobRegistry)]);
};
