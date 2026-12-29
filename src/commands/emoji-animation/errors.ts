export class EmojiAnimationUserError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "EmojiAnimationUserError";
  }
}
