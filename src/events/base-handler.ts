import type { EventContext } from "./types";

export abstract class BaseEventHandler {
  public abstract readonly eventType: string;

  public abstract handle(ctx: EventContext): Promise<void>;
}
