/** What a tool answers with: text, in the shape the Model Context Protocol gives it. */
export type TextResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: true;
};

/** What a tool answers when it could not do what was asked: why, and what to do. */
export type ErrorResult = TextResult & { isError: true };

/** A tool result with `text`. */
export const textResult = (text: string): TextResult => ({ content: [{ type: 'text', text }] });

/** A tool result with `value` as JSON, laid out for whoever reads it. */
export const jsonResult = (value: unknown): TextResult => textResult(JSON.stringify(value, null, 2));

/** A tool error result with `text`. */
export const errorResult = (text: string): ErrorResult => ({ content: [{ type: 'text', text }], isError: true });
