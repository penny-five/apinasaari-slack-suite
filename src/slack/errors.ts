export class SlackApiError extends Error {
  public readonly method: string;
  public readonly errorCode: string;

  public constructor(method: string, errorCode: string) {
    super(`Slack ${method} error: ${errorCode}`);
    this.name = "SlackApiError";
    this.method = method;
    this.errorCode = errorCode;
  }
}
