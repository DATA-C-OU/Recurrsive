/**
 * @module @recurrsive/server/http-error
 *
 * What the server refuses, or cannot do, said to whoever asked: an error
 * whose message was written to be read, with the status it is answered with.
 * It is thrown from wherever that is known, and answered in one place
 * (`middleware/error-handler.ts`), whether or not a route catches it on the
 * way.
 */

export class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly code?: string) {
    super(message);
    this.name = 'HttpError';
  }
}
