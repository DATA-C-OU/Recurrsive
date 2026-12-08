/**
 * Custom error hierarchy for the Recurrsive runtime.
 *
 * All errors extend {@link RecurrsiveError} so that callers can
 * catch at any granularity — from a specific domain error up to the
 * root class.
 *
 * @module
 */

/**
 * Base error class for all Recurrsive-specific errors.
 *
 * @example
 * ```ts
 * try {
 *   throw new RecurrsiveError('Something failed', 'UNKNOWN');
 * } catch (err) {
 *   if (err instanceof RecurrsiveError) {
 *     console.error(err.code, err.message);
 *   }
 * }
 * ```
 */
export class RecurrsiveError extends Error {
  /** Machine-readable error code. */
  public readonly code: string;

  /**
   * @param message - Human-readable error message.
   * @param code - Machine-readable error code.
   * @param cause - Optional underlying cause.
   */
  constructor(message: string, code: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'RecurrsiveError';
    this.code = code;
    // Maintain proper prototype chain for instanceof checks
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Serialize the error to a plain object suitable for JSON logging.
   *
   * @returns Plain object with error details.
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      stack: this.stack,
      cause: this.cause instanceof Error
        ? { name: this.cause.name, message: this.cause.message, stack: this.cause.stack }
        : this.cause,
    };
  }
}

/**
 * Error thrown by the reasoning (debate) engine.
 *
 * @example
 * ```ts
 * throw new ReasoningError('LLM context window exceeded', 'CONTEXT_OVERFLOW');
 * ```
 */
export class ReasoningError extends RecurrsiveError {
  /**
   * @param message - Human-readable error message.
   * @param code - Machine-readable error code.
   * @param cause - Optional underlying cause.
   */
  constructor(message: string, code: string, cause?: unknown) {
    super(message, code, cause);
    this.name = 'ReasoningError';
  }
}

/**
 * Error thrown by the knowledge graph layer.
 *
 * @example
 * ```ts
 * throw new GraphError('Connection to PostgreSQL lost', 'CONNECTION_LOST');
 * ```
 */
export class GraphError extends RecurrsiveError {
  /**
   * @param message - Human-readable error message.
   * @param code - Machine-readable error code.
   * @param cause - Optional underlying cause.
   */
  constructor(message: string, code: string, cause?: unknown) {
    super(message, code, cause);
    this.name = 'GraphError';
  }
}

/**
 * Error thrown when project configuration is invalid or missing.
 *
 * @example
 * ```ts
 * throw new ConfigError('Missing required field: project.name', 'MISSING_FIELD');
 * ```
 */
export class ConfigError extends RecurrsiveError {
  /**
   * @param message - Human-readable error message.
   * @param code - Machine-readable error code.
   * @param cause - Optional underlying cause.
   */
  constructor(message: string, code: string, cause?: unknown) {
    super(message, code, cause);
    this.name = 'ConfigError';
  }
}

