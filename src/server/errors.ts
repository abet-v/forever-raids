/** Errors carrying an HTTP status; the app's error handler turns them into JSON responses. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Introuvable') {
    super(404, 'not_found', message)
  }
}

export class ConflictError extends HttpError {
  constructor(message: string) {
    super(409, 'conflict', message)
  }
}

export class ValidationError extends HttpError {
  constructor(message: string) {
    super(400, 'invalid', message)
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = 'Réservé aux officiers') {
    super(403, 'forbidden', message)
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Connexion requise') {
    super(401, 'unauthorized', message)
  }
}
