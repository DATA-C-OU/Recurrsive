import { describe, it, expect } from 'vitest';
import {
  ProductError,
  ReasoningError,
  GraphError,
  ConfigError,
} from '../../utils/errors.js';

// ---------------------------------------------------------------------------
// ProductError (base class)
// ---------------------------------------------------------------------------
describe('ProductError', () => {
  it('constructs with message and code', () => {
    const err = new ProductError('Something failed', 'UNKNOWN');
    expect(err.message).toBe('Something failed');
    expect(err.code).toBe('UNKNOWN');
  });

  it('is an instance of Error', () => {
    const err = new ProductError('fail', 'ERR');
    expect(err).toBeInstanceOf(Error);
  });

  it('is an instance of ProductError', () => {
    const err = new ProductError('fail', 'ERR');
    expect(err).toBeInstanceOf(ProductError);
  });

  it('has name set to "ProductError"', () => {
    const err = new ProductError('fail', 'ERR');
    expect(err.name).toBe('ProductError');
  });

  it('has a stack trace', () => {
    const err = new ProductError('fail', 'ERR');
    expect(err.stack).toBeDefined();
    expect(typeof err.stack).toBe('string');
  });

  it('supports cause chaining with an Error', () => {
    const cause = new Error('root cause');
    const err = new ProductError('wrapper', 'WRAP', cause);
    expect(err.cause).toBe(cause);
  });

  it('supports cause chaining with a non-Error value', () => {
    const err = new ProductError('wrapper', 'WRAP', 'string cause');
    expect(err.cause).toBe('string cause');
  });

  it('has undefined cause when not provided', () => {
    const err = new ProductError('no cause', 'NC');
    expect(err.cause).toBeUndefined();
  });

  describe('toJSON', () => {
    it('serializes to a plain object with expected keys', () => {
      const err = new ProductError('fail', 'CODE');
      const json = err.toJSON();

      expect(json).toHaveProperty('name', 'ProductError');
      expect(json).toHaveProperty('code', 'CODE');
      expect(json).toHaveProperty('message', 'fail');
      expect(json).toHaveProperty('stack');
    });

    it('serializes Error cause with name, message, stack', () => {
      const cause = new TypeError('type fail');
      const err = new ProductError('wrap', 'W', cause);
      const json = err.toJSON();

      expect(json['cause']).toEqual(
        expect.objectContaining({
          name: 'TypeError',
          message: 'type fail',
        }),
      );
      expect((json['cause'] as Record<string, unknown>)['stack']).toBeDefined();
    });

    it('serializes non-Error cause as-is', () => {
      const err = new ProductError('wrap', 'W', { detail: 42 });
      const json = err.toJSON();
      expect(json['cause']).toEqual({ detail: 42 });
    });

    it('has undefined cause in JSON when no cause', () => {
      const err = new ProductError('no cause', 'NC');
      expect(err.toJSON()['cause']).toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------
// ReasoningError
// ---------------------------------------------------------------------------
describe('ReasoningError', () => {
  it('constructs with message and code', () => {
    const err = new ReasoningError('context overflow', 'CONTEXT_OVERFLOW');
    expect(err.message).toBe('context overflow');
    expect(err.code).toBe('CONTEXT_OVERFLOW');
  });

  it('has name "ReasoningError"', () => {
    const err = new ReasoningError('fail', 'ERR');
    expect(err.name).toBe('ReasoningError');
  });

  it('is instanceof ReasoningError, ProductError, and Error', () => {
    const err = new ReasoningError('fail', 'ERR');
    expect(err).toBeInstanceOf(ReasoningError);
    expect(err).toBeInstanceOf(ProductError);
    expect(err).toBeInstanceOf(Error);
  });

  it('supports cause chaining', () => {
    const cause = new Error('llm timeout');
    const err = new ReasoningError('debate fail', 'TIMEOUT', cause);
    expect(err.cause).toBe(cause);
  });

  it('toJSON works (inherits base)', () => {
    const err = new ReasoningError('fail', 'R_ERR');
    const json = err.toJSON();
    expect(json).toHaveProperty('name', 'ReasoningError');
    expect(json).toHaveProperty('code', 'R_ERR');
  });
});

// ---------------------------------------------------------------------------
// GraphError
// ---------------------------------------------------------------------------
describe('GraphError', () => {
  it('constructs with message and code', () => {
    const err = new GraphError('connection lost', 'CONNECTION_LOST');
    expect(err.message).toBe('connection lost');
    expect(err.code).toBe('CONNECTION_LOST');
  });

  it('has name "GraphError"', () => {
    const err = new GraphError('fail', 'ERR');
    expect(err.name).toBe('GraphError');
  });

  it('is instanceof GraphError, ProductError, and Error', () => {
    const err = new GraphError('fail', 'ERR');
    expect(err).toBeInstanceOf(GraphError);
    expect(err).toBeInstanceOf(ProductError);
    expect(err).toBeInstanceOf(Error);
  });

  it('supports cause chaining', () => {
    const cause = new Error('pg connection refused');
    const err = new GraphError('graph down', 'CONN_ERR', cause);
    expect(err.cause).toBe(cause);
  });

  it('toJSON works (inherits base)', () => {
    const err = new GraphError('fail', 'G_ERR');
    const json = err.toJSON();
    expect(json).toHaveProperty('name', 'GraphError');
    expect(json).toHaveProperty('code', 'G_ERR');
  });
});

// ---------------------------------------------------------------------------
// ConfigError
// ---------------------------------------------------------------------------
describe('ConfigError', () => {
  it('constructs with message and code', () => {
    const err = new ConfigError('missing field', 'MISSING_FIELD');
    expect(err.message).toBe('missing field');
    expect(err.code).toBe('MISSING_FIELD');
  });

  it('has name "ConfigError"', () => {
    const err = new ConfigError('fail', 'ERR');
    expect(err.name).toBe('ConfigError');
  });

  it('is instanceof ConfigError, ProductError, and Error', () => {
    const err = new ConfigError('fail', 'ERR');
    expect(err).toBeInstanceOf(ConfigError);
    expect(err).toBeInstanceOf(ProductError);
    expect(err).toBeInstanceOf(Error);
  });

  it('supports cause chaining', () => {
    const cause = new Error('file not found');
    const err = new ConfigError('config load fail', 'LOAD', cause);
    expect(err.cause).toBe(cause);
  });

  it('toJSON works (inherits base)', () => {
    const err = new ConfigError('fail', 'C_ERR');
    const json = err.toJSON();
    expect(json).toHaveProperty('name', 'ConfigError');
    expect(json).toHaveProperty('code', 'C_ERR');
  });
});

// ---------------------------------------------------------------------------
// Cross-cutting: hierarchy checks
// ---------------------------------------------------------------------------
describe('Error hierarchy cross-checks', () => {
  it('all subclasses are instances of ProductError', () => {
    const errors = [
      new ReasoningError('m', 'c'),
      new GraphError('m', 'c'),
      new ConfigError('m', 'c'),
    ];

    for (const err of errors) {
      expect(err).toBeInstanceOf(ProductError);
      expect(err).toBeInstanceOf(Error);
    }
  });

  it('ConfigError is not instanceof GraphError', () => {
    const err = new ConfigError('m', 'c');
    expect(err).not.toBeInstanceOf(GraphError);
  });

  it('can be caught by catching ProductError', () => {
    let caught = false;
    try {
      throw new GraphError('test', 'TEST');
    } catch (e) {
      if (e instanceof ProductError) {
        caught = true;
      }
    }
    expect(caught).toBe(true);
  });
});
