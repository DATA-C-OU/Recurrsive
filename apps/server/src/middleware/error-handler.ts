/**
 * @module @recurrsive/server/middleware/error-handler
 *
 * Global error handler for the Recurrsive API server.
 *
 * Provides consistent JSON error responses, request ID tracking,
 * and safe error serialisation (no internal details leaked in production).
 *
 * @packageDocumentation
 */

import type { FastifyInstance, FastifyError, FastifyRequest, FastifyReply } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { redactRequestUrl } from './audit.js';

const logger = createLogger({ context: { component: 'server:error-handler' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Standard error response body. */
export interface ErrorResponse {
  error: string;
  message: string;
  statusCode: number;
  requestId?: string;
  /** Machine-readable reason, when the server has one (e.g. UNKNOWN_PROJECT). */
  code?: string;
}

/**
 * Answer 500 for a failure the server did not expect, as the global handler
 * does: the error's detail goes to the log with the request's id, and the
 * client is told what failed and which request to quote, never the error's
 * own text (a file path, a SQL statement, a provider's message, a stack).
 * Every route that catches an unexpected error answers through this; a guard
 * test refuses an error's message in a 5xx body anywhere else.
 */
export function sendInternalError(request: FastifyRequest, reply: FastifyReply, err: unknown, what: string): FastifyReply {
  logger.error(what, {
    requestId: request.id,
    method: request.method,
    url: redactRequestUrl(request.url, request.params), // an invite's token, a ticket: credentials never reach the log
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  const body: ErrorResponse = {
    error: 'Internal Server Error',
    message: `${what}. The details are in the server log under request ${request.id}.`,
    statusCode: 500,
    requestId: request.id,
  };
  return reply.status(500).send(body);
}

// ---------------------------------------------------------------------------
// Error Handler
// ---------------------------------------------------------------------------

/**
 * A request that failed its schema, said with the name of what is wrong: a
 * field of the body, or a query parameter. `unknown` is a name the route
 * does not take; the others are a value it does not take (outside its list,
 * missing, of the wrong type or out of range). Null when ajv's error names
 * nothing to say it about.
 */
function validationProblem(error: FastifyError): { kind: 'unknown' | 'value'; message: string } | null {
  const v = error.validation?.[0];
  if (!v) return null;
  const inQuery = error.validationContext === 'querystring';
  const where = !inQuery && error.validationContext ? ` in the ${error.validationContext}` : '';
  const named = (name: string): string => (inQuery ? `Query parameter "${name}"` : `Field "${name}"`);
  const path = v.instancePath.replace(/^\//, '').replace(/\//g, '.');

  const unknown = v.params?.['additionalProperty'];
  if (v.keyword === 'additionalProperties' && typeof unknown === 'string') {
    // "must NOT have additional properties" does not say which one
    return { kind: 'unknown', message: inQuery ? `Unknown query parameter "${unknown}".` : `Unknown field "${unknown}"${where}.` };
  }
  const allowed = v.params?.['allowedValues'];
  if (v.keyword === 'enum' && Array.isArray(allowed)) {
    // "must be equal to one of the allowed values" names neither the field nor the values
    return { kind: 'value', message: `${path ? named(path) : 'The value'}${where} must be one of: ${allowed.join(', ')}.` };
  }
  const missing = v.params?.['missingProperty'];
  if (v.keyword === 'required' && typeof missing === 'string') {
    return { kind: 'value', message: `${named(path ? `${path}.${missing}` : missing)} is required${where}.` };
  }
  // A query parameter of the wrong type, out of range or not in its format: its name, then ajv's own words ("must be <= 500")
  if (inQuery && path && v.message) return { kind: 'value', message: `${named(path)} ${v.message}.` };
  return null;
}

/**
 * Register a global error handler on the Fastify instance.
 *
 * - Maps known Fastify validation errors to 400
 * - Maps known application errors to appropriate status codes
 * - Catches unexpected errors with 500
 * - Logs all errors for debugging
 * - Never leaks stack traces or internal details
 *
 * @param app - The Fastify instance.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler(
    (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
      const requestId = request.id;

      // Determine status code
      let statusCode = error.statusCode ?? 500;
      let errorType = 'Internal Server Error';
      let message = 'An unexpected error occurred';

      const problem = validationProblem(error);
      if (problem) {
        statusCode = 400;
        errorType = problem.kind === 'unknown' ? 'Validation Error' : statusCodeName(400);
        message = problem.message;
      } else if (statusCode >= 400 && statusCode < 500) {
        // Client errors — safe to expose message
        errorType = statusCodeName(statusCode);
        message = error.message;
      } else if (error.validation) {
        // Fastify schema validation error
        statusCode = 400;
        errorType = 'Validation Error';
        message = error.message;
      } else if (error.code === 'FST_ERR_NOT_FOUND') {
        statusCode = 404;
        errorType = 'Not Found';
        message = 'The requested resource was not found';
      } else {
        // 5xx — log full error but don't expose details
        logger.error('Unhandled server error', {
          requestId,
          method: request.method,
          url: redactRequestUrl(request.url, request.params),
          error: error.message,
          stack: error.stack,
        });
      }

      const response: ErrorResponse = {
        error: errorType,
        message,
        statusCode,
        requestId,
        // Our own machine-readable codes (UNKNOWN_PROJECT, ...) for client errors; never Fastify's internals
        ...(statusCode < 500 && error.code && !error.code.startsWith('FST_') ? { code: error.code } : {}),
      };

      reply.status(statusCode).send(response);
    },
  );

  // 404 handler for unmatched routes
  app.setNotFoundHandler((_request: FastifyRequest, reply: FastifyReply) => {
    reply.status(404).send({
      error: 'Not Found',
      message: 'The requested endpoint does not exist',
      statusCode: 404,
    });
  });
}

/**
 * Map a status code to its standard name.
 */
function statusCodeName(code: number): string {
  const names: Record<number, string> = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    405: 'Method Not Allowed',
    408: 'Request Timeout',
    409: 'Conflict',
    413: 'Payload Too Large',
    422: 'Unprocessable Entity',
    429: 'Too Many Requests',
  };
  return names[code] ?? 'Client Error';
}
