export class PomputinUserError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "PomputinUserError";
  }
}
