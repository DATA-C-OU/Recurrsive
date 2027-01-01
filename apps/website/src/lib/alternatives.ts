/**
 * The tools the product is weighed against, and what a person asks of each
 * before choosing. What is said of another tool was read on its maker's own
 * pages (src/data/alternatives.json): every answer keeps the page and the
 * words it rests on, and `scripts/alternatives.mjs` reads those pages again
 * and says which no longer say it. What a maker does not say is written as
 * not stated, never as a no.
 */

import data from '@/data/alternatives.json';
import { MCP } from './references';
import { ANALYZERS, RULES } from './results';

/** Where something is said, and the words that say it. */
export interface Source { url: string; quote: string }

/** What a maker says to one question. */
export interface Answer {
  says: string;
  /** The answer in a few words, where it stands beside every other tool's. */
  short?: string;
  /** The pages it rests on; none where the maker does not say. */
  from: readonly Source[];
}

export type QuestionId = keyof (typeof data.tools)[number]['answers'];

export interface Alternative {
  /** The last part of its page's address. */
  id: string;
  name: string;
  /** What it is, as the end of "SonarQube is …". */
  is: string;
  site: string;
  /** Who should take it, as the end of "Choose SonarQube when …". */
  choose: string;
  answers: Readonly<Record<QuestionId, Answer>>;
  /** What it does and the product does not, or does less well. */
  better: ReadonlyArray<{ says: string } & Source>;
  /** What the product does that its maker does not say of it. */
  ours: readonly string[];
  /** How the two stand side by side. */
  together: string;
}

/** The day the makers' pages were read. */
export const READ_ON: string = data.read_on;
export const ALTERNATIVES: readonly Alternative[] = data.tools;

/** Who should take the product, as the end of the same sentence. */
export const CHOOSE_THIS = 'You want one short list of what is worth doing first, on your own machines and at no cost.';

const LANGUAGES = 'TypeScript, JavaScript, Python, Go';

/** What a person asks before choosing, in that order, with what is true of the product. `glance` heads its column where all tools stand together. */
export const QUESTIONS: ReadonlyArray<{ id: QuestionId; asks: string; glance?: string; says: string; short?: string; see: { path: string; title: string } }> = [
  {
    id: 'finds', asks: 'What does it find, and in which languages?', glance: 'Reads', short: LANGUAGES,
    says: `${RULES.length} rules in ${ANALYZERS.length} areas: security, calls to language models, reliability, dependencies, architecture, the API contract and what a repository lacks. They read ${LANGUAGES.replace(', Go', ' and Go')}. That is far fewer rules and languages than a broad scanner has.`,
    see: { path: '/docs/rules', title: 'Every rule' },
  },
  {
    id: 'runs', asks: 'Can it run on our own machines, for free?', glance: 'On your own machines', short: 'All of it, open source',
    says: 'Yes, all of it: the command line, the CI action, the server, the dashboard and the MCP server are open source under Apache-2.0. On one person’s computer a single command opens the whole dashboard, with no account, no Docker and no database; a team hosts the same. Your code stays there unless you connect a language model.',
    see: { path: '/docs/your-data', title: 'Every request it can make' },
  },
  {
    id: 'costs', asks: 'What does it cost for a private repository?', glance: 'Private repository', short: 'Free',
    says: 'Nothing. There is no paid plan, and so no hosted service and no support contract either. If you connect a language model, you pay its provider.',
    see: { path: '/#pricing', title: 'Pricing' },
  },
  {
    id: 'follows', asks: 'Does it follow untrusted input from file to file?',
    says: 'Yes. Request data is followed across functions and files into SQL, a shell command or an address the server connects to, in all four languages, and into evaluated code in all but Go.',
    see: { path: '/docs/rules#security', title: 'The security rules' },
  },
  {
    id: 'orders', asks: 'What decides what comes first?',
    says: 'One formula, shown with its numbers: how severe it is, times how sure the rule is, for an hour of work. The hours are the rule’s author’s estimate and have not been compared with real fixes.',
    see: { path: '/docs/architecture', title: 'How ranking is computed' },
  },
  {
    id: 'fixes', asks: 'Does it write fixes, and what is checked before you see one?', glance: 'Checked before you see a fix', short: 'The rules read the fixed copy again',
    says: 'Yes, with a language model of yours. The fix is made on a copy and the rules read it again: the finding is gone, nothing new is found, every file still parses, every import still leads to a file. One that fails is shown as not proven. Your tests are not run.',
    see: { path: '/docs/limits', title: 'What “proven” does not say' },
  },
  {
    id: 'opens', asks: 'Does it open the pull request?',
    says: 'Yes, on GitHub and GitLab, once an admin turns that on for the project: a person presses, and a proven fix is opened on a branch of its own. Nothing is merged. Anywhere else, a fix is a patch you apply with one command.',
    see: { path: '/docs/getting-started', title: 'Getting started' },
  },
  {
    id: 'after', asks: 'Does it say when a fix landed, and when the problem came back?', glance: 'After the fix', short: 'Verified, and reopened if it returns',
    says: 'Yes. The next analysis verifies it once the rule no longer finds it and its code changed, and reopens it when it returns. What disappears with no change to its code is not counted as a fix.',
    see: { path: '/docs/architecture', title: 'How an outcome is verified' },
  },
  {
    id: 'agents', asks: 'Can a coding agent use it?',
    says: `Yes, over MCP with ${MCP.tools.length} tools, or by the command line. An agent reads the same list, records decisions and checks each edit before it is done.`,
    see: { path: '/docs/mcp', title: 'MCP server' },
  },
  {
    id: 'history', asks: 'Does it read the git history?',
    says: 'Yes, a year of it, for five rules: complex code that changes often, files that change together, code one person alone changes, files that keep needing fixes, and fixes that other copies did not get. It does not follow these over time or look at teams.',
    see: { path: '/docs/rules', title: 'Every rule' },
  },
];
