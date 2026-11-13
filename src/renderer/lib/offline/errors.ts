export class ServerUnreachableError extends Error {
  constructor(message = "Server is unreachable", options?: ErrorOptions) {
    super(message, options);
    this.name = "ServerUnreachableError";
  }
}

export function isServerUnreachableError(
  error: unknown
): error is ServerUnreachableError {
  return error instanceof ServerUnreachableError;
}
