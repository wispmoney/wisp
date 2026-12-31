export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
    public code?: string,
  ) {
    super(message);
  }

  toasted = false;

  body: unknown = undefined;
}

export class NetworkError extends HttpError {
  constructor(
    public wispAnswers = false,
    public sent = false,
  ) {
    super(0, "Can't reach Wisp. Try again in a moment.");
  }
}
