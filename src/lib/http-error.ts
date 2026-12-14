/** Throw from anywhere in a request; the error handler turns it into `{ error }` JSON. */
export class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }

  static badRequest(message: string) {
    return new HttpError(400, message)
  }
  static notFound(message = 'Resource not found') {
    return new HttpError(404, message)
  }
  static conflict(message: string) {
    return new HttpError(409, message)
  }
}
