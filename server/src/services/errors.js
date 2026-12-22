// A business-rule error. `code` is machine-readable (agents and tests branch on it), `message` is for humans.
export class AppError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
