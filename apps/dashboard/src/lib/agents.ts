/**
 * @module Coding agents
 *
 * The agents an opportunity can be opened in, by the links each documents.
 * Both fill the prompt in and send nothing until the person does. An agent
 * without a documented link is reached by copying the prompt.
 */

export interface Agent {
  name: string;
  /** The address that opens it with this prompt. */
  open: (prompt: string, github: string | null) => string;
}

export const AGENTS: readonly Agent[] = [
  {
    // https://code.claude.com/docs/en/deep-links: opens in the person's own clone of `repo`, when it has seen one
    name: 'Claude Code',
    open: (prompt, github) => `claude-cli://open?${github ? `repo=${encodeURIComponent(github)}&` : ''}q=${encodeURIComponent(prompt)}`,
  },
  {
    // https://cursor.com/docs/reference/deeplinks: the app is named Grok Build now, and keeps this scheme
    name: 'Cursor (Grok Build)',
    open: (prompt) => `cursor://anysphere.cursor-deeplink/prompt?text=${encodeURIComponent(prompt)}`,
  },
];
