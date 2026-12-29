import type { BaseEventHandler } from "./base-handler";
import { MessageAnalysisEventHandler } from "./message-analysis/handler";
import type { EventContext } from "./types";

export class EventRegistry {
  private readonly handlers = new Map<string, BaseEventHandler[]>();

  public register(handler: BaseEventHandler): this {
    const existing = this.handlers.get(handler.eventType);
    if (existing) {
      existing.push(handler);
    } else {
      this.handlers.set(handler.eventType, [handler]);
    }
    return this;
  }

  public async dispatch(ctx: EventContext): Promise<void> {
    const matching = this.handlers.get(ctx.event.type);
    if (!matching || matching.length === 0) {
      return;
    }

    for (const handler of matching) {
      await handler.handle(ctx);
    }
  }
}

export const createDefaultEventRegistry = (): EventRegistry => {
  return new EventRegistry().register(new MessageAnalysisEventHandler());
};
