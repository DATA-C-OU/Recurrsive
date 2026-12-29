/**
 * Custom error hierarchy for the runtime.
 *
 * All errors extend {@link ProductError} so that callers can
 * catch at any granularity — from a specific domain error up to the
 * root class.
 *
 * @module
 */

/**
 * Base error class for all the product-specific errors.
 *
 * @example
 * ```ts
 * try {
 *   throw new ProductError('Something failed', 'UNKNOWN');
 * } catch (err) {
 *   if (err instanceof ProductError) {
 *     console.error(err.code, err.message);
 *   }
 * }
 * ```
 */
export class ProductError extends Error {
  /** Machine-readable error code. */
  public readonly code: string;

  /**
   * @param message - Human-readable error message.
   * @param code - Machine-readable error code.
   * @param cause - Optional underlying cause.
   */
  constructor(message: string, code: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ProductError';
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
export class ReasoningError extends ProductError {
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
export class GraphError extends ProductError {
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
export class ConfigError extends ProductError {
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

