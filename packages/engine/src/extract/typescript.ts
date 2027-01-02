/**
 * TypeScript / JavaScript fact extraction on the TypeScript compiler AST.
 *
 * One syntactic pass per file (no type checker, so it is fast and works on
 * any project without its dependencies installed). Facts that need
 * cross-file information (import resolution, LLM client timeouts) are
 * completed by the pipeline afterwards.
 */

import ts from 'typescript';
import { posix } from 'node:path';
import { addUnder, appendAll, isComplexFunction, stableId } from '#core';
import type {
  CarriedValue,
  DangerousCallFact,
  EnvVarFact,
  FactLocation,
  HttpFramework,
  ImportFact,
  LlmCallFact,
  LlmClientFact,
  LlmProvider,
  OutboundCallFact,
  Presence,
  SymbolFact,
} from '#core';
import { defaultHandlerOf, routeConfigOf, routeModuleOf } from './placed-routes.js';
import { asksForUnchecked, MOST_BEFORE, offersUnchecked } from './tls-choice.js';
import { noFacts, type FileFacts } from './file-facts.js';
import { assignsSecret, redact, settleSecrets } from './secrets.js';
import { asksAPerson, awaitsIterationWork, countedBy, endsOnLastTry, goesThroughAList, iterationsIndependent, saysItRanOut, statementsAfter } from './ts-loops.js';
import { erasedImports, exportsOf, importBindings, importedNames, loadBindings, reexportedNames, takenFrom } from './ts-module.js';
import { CallRecorder, calleeRef, resultIsKept } from './ts-calls.js';
import { Carried, HANDS_ITEMS } from './ts-carried.js';
import { UrlGuards } from './url-guard.js';
import { distinctValues } from './carried-values.js';
import { holdsSql, runsAsSql } from './sql-text.js';
import { codeText } from './ts-code-text.js';
import { checkedParameters, takesBodyOf } from './ts-input.js';
import { parseSource, scriptKindOf } from './ts-parse.js';
import { madeInPlace, routerFramework, routerOf } from './ts-routes.js';
import { packagesLoadedByValue } from './ts-loaded-names.js';
import { MountRecorder } from './ts-mounts.js';
import { ROUTER_RECEIVER, routeRegistrations, type CallSite } from './ts-route-calls.js';
import { addressIn, commandRun, httpClientOf, isOwnText, queryRun } from './ts-sinks.js';
import { sameNames } from './ts-names.js';
import { MOST_IN_A_FILE, handsOn, keptSteps, type StepReader } from './ts-passed.js';
import { objectProps, onOneBranchOnly, optionPresence, propName, written } from './ts-options.js';
import { withoutPassedOn } from './env-given.js';
import { environmentDefinitions } from './ts-env.js';
import { extractObjectReconstructions } from './ts-object-reconstruction.js';
import { typescriptSavedOver } from './ts-saved-over.js';
import { elementMade, isSafeMarkup, markupHanded } from './ts-markup.js';
import { EITHER_OPERATORS, bindingNames, chainText, declarationOf, isAssignment, isCallback, isWrittenText, keptAs, parameterFor, rootIdentifier, stringValue, unwrap } from './ts-syntax.js';
import type { Binding } from './ts-syntax.js';
import { ownTextOf } from './ts-text.js';
import { extractNest, nestApplication } from './ts-nest.js';
import { frameworkOfPackage, isPackageName, isRuntimeModule, packageNameOf } from './frameworks.js';
import { moduleOfTs, writtenTs } from './written.js';

/** Import specifier → LLM provider. */
const PROVIDER_MODULES: Array<[RegExp, LlmProvider]> = [
  [/^openai(\/|$)/, 'openai'],
  [/^@anthropic-ai\/(sdk|bedrock-sdk|vertex-sdk)(\/|$)/, 'anthropic'],
  [/^@google\/(generative-ai|genai)(\/|$)/, 'google'],
  [/^@google-cloud\/vertexai(\/|$)/, 'google'],
  [/^@mistralai\/mistralai(\/|$)/, 'mistral'],
  [/^cohere-ai(\/|$)/, 'cohere'],
  [/^groq-sdk(\/|$)/, 'groq'],
  [/^@aws-sdk\/client-bedrock-runtime(\/|$)/, 'bedrock'],
  [/^ollama(\/|$)/, 'ollama'],
  [/^ai$/, 'vercel_ai'],
  [/^@ai-sdk\//, 'vercel_ai'],
  [/^(@langchain\/|langchain(\/|$))/, 'langchain'],
  [/^llamaindex(\/|$)/, 'llamaindex'],
];

const CLIENT_CLASSES: Record<string, LlmProvider | undefined> = {
  OpenAI: 'openai',
  AzureOpenAI: 'azure_openai',
  Anthropic: 'anthropic',
  AnthropicBedrock: 'anthropic',
  AnthropicVertex: 'anthropic',
  GoogleGenerativeAI: 'google',
  GoogleGenAI: 'google',
  VertexAI: 'google',
  Mistral: 'mistral',
  MistralClient: 'mistral',
  CohereClient: 'cohere',
  CohereClientV2: 'cohere',
  Groq: 'groq',
  BedrockRuntimeClient: 'bedrock',
  Ollama: 'ollama',
  ChatOpenAI: 'langchain',
  ChatAnthropic: 'langchain',
};

/** Method chains that invoke a model, with the provider they imply. */
const LLM_CHAINS: Array<{ re: RegExp; api: string; provider?: LlmProvider; /** Every call of it says which model it asks. */ namesModel?: true }> = [
  { re: /\.messages\.(create|stream)$/, api: 'messages.create', provider: 'anthropic', namesModel: true },
  { re: /\.beta\.chat\.completions\.(parse|stream)$/, api: 'chat.completions.parse', provider: 'openai', namesModel: true },
  { re: /\.chat\.completions\.(create|parse|stream)$/, api: 'chat.completions.create', provider: 'openai', namesModel: true },
  { re: /\.responses\.(create|parse|stream)$/, api: 'responses.create', provider: 'openai', namesModel: true },
  { re: /(^|\.)completions\.create$/, api: 'completions.create', namesModel: true },
  { re: /\.(generateContent|generateContentStream)$/, api: 'generateContent', provider: 'google' },
  { re: /\.models\.generateContent(Stream)?$/, api: 'models.generateContent', provider: 'google' },
  { re: /\.chat\.(complete|stream)$/, api: 'chat.complete', provider: 'mistral' },
  { re: /\.converse(Stream)?$/, api: 'converse', provider: 'bedrock' },
];

const VERCEL_AI_FUNCS = new Set(['generateText', 'streamText', 'generateObject', 'streamObject']);



/** A name that holds a security value ends with its word: `token`, `resetToken`, `nonce`; `tokensIn` and `maxTokens` count a model's tokens. */
const TOKENISH_NAME = /(token|secret|password|passwd|passphrase|nonce|salt|otp|apikey|api_key|sessionid|session_id)$/i;
const NON_INTERACTIVE = new Set(['div', 'span', 'li', 'p', 'td', 'tr', 'section', 'article', 'img', 'label', 'ul', 'h1', 'h2', 'h3', 'h4']);

interface Scope {
  name: string;
  /**
   * The function the call graph counts this code's calls for: the scope's
   * own when it has a name or answers a route, the enclosing one's for a
   * function written in place (a callback runs as part of, or after, what
   * hands it over).
   */
  graphNode: string;
  /** try-block nesting depth inside this function. */
  tryDepth: number;
  loopDepth: number;
  async: boolean;
  /** Function node, for local text checks (JSON.parse, schema validation). */
  node: ts.Node | undefined;
  /** Names holding the signed-in identity (from an auth call), with where each starts to hold it. Inherited by closures. */
  identity: Map<string, number>;
  /** Names holding a model's answer or what was read from it: which calls answered, and where each name starts to hold it. Inherited by closures. */
  answers: Map<string, { from: number; calls: Set<string> }>;
  /** Privileged queries made in this function and the closures inside it: each learns, when the function ends, whether it checks ownership. */
  privileged: DangerousCallFact[];
  /** The function compares a value with the signed-in identity (`row.user_id !== profile.user_id`, `user.role === 'admin'`). */
  checksIdentity: boolean;
  /** A privileged query tied to the signed-in user has been made (here or in an enclosing function): the rows after it were looked up as theirs. */
  scopedQuery: boolean;
  /**
   * Depth of code that runs while an error is already being handled: a catch
   * that rethrows or uses its error, or a finally. A best-effort cleanup there
   * (`rollback().catch(() => {})`) ignores only its own failure.
   */
  cleanup: number;
}

/** A catch clause that rethrows, or reads the error it caught (to log, wrap or record it). */
function handlesCaughtError(clause: ts.CatchClause, sf: ts.SourceFile): boolean {
  const name = clause.variableDeclaration && ts.isIdentifier(clause.variableDeclaration.name) ? clause.variableDeclaration.name.text : null;
  let handles = false;
  const visit = (n: ts.Node) => {
    if (handles || ts.isFunctionLike(n)) return; // a callback's throw is not this clause's
    if (ts.isThrowStatement(n) || (name && ts.isIdentifier(n) && n.text === name && n.getStart(sf) > clause.block.getStart(sf))) {
      handles = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(clause.block);
  return handles;
}


function isLiteralish(node: ts.Node): boolean {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node);
}

function isDynamicString(node: ts.Node | undefined): boolean {
  if (!node) return false;
  if (ts.isTemplateExpression(node)) return node.templateSpans.length > 0;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return !(isLiteralish(node.left) && isLiteralish(node.right));
  }
  return !isLiteralish(node);
}

/** Whether the text a sink is handed is made as the program runs, and the names of other files that would settle that it is not. */
function madeAsItRuns(text: ts.Expression | readonly ts.Expression[] | undefined, isWritten: (e: ts.Expression, elsewhere: Set<string>) => boolean = isWrittenText): Pick<DangerousCallFact, 'dynamic' | 'writtenIf'> {
  const elsewhere = new Set<string>();
  if (!text) return { dynamic: false };
  if (![text].flat().every((t) => isWritten(t, elsewhere))) return { dynamic: true };
  return elsewhere.size === 0 ? { dynamic: false } : { dynamic: true, writtenIf: [...elsewhere].sort() };
}

/** The text a string is written with, each value put into it standing as one word (`select ? from users`). */
function templateText(node: ts.Node): string {
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((s) => `?${s.literal.text}`).join('');
  if (ts.isBinaryExpression(node)) return templateText(node.left) + templateText(node.right);
  return stringValue(node) ?? '?';
}

/**
 * Cognitive complexity (G. Ann Campbell, SonarSource, 2017): how hard a
 * function is to follow, not how many paths it has. Each break in the flow
 * (if, else, a loop, switch, catch, a ternary, a labeled jump) adds one, and
 * one more for each level it is nested at; a run of the same boolean
 * operator adds one however long it is. A flat list of tests or a long
 * `a || b || c` reads easily and scores low; nested branches score high.
 * Nested functions and classes are measured on their own.
 */
function complexityOf(fn: ts.Node): number {
  let total = 0;
  const nested = (child: ts.Node | undefined, level: number): void => { if (child) visit(child, level); };
  const ifStatement = (node: ts.IfStatement, nesting: number): void => {
    const elseIf = ts.isIfStatement(node.parent) && node.parent.elseStatement === node;
    total += elseIf ? 1 : 1 + nesting;
    nested(node.expression, nesting);
    nested(node.thenStatement, nesting + 1);
    if (node.elseStatement && ts.isIfStatement(node.elseStatement)) nested(node.elseStatement, nesting);
    else if (node.elseStatement) { total += 1; nested(node.elseStatement, nesting + 1); }
  };
  const conditional = (node: ts.ConditionalExpression, nesting: number): void => {
    // `a ? x : b ? y : z` reads as else-if: a chained ternary adds one, not a level
    const chained = ts.isConditionalExpression(node.parent) && node.parent.whenFalse === node;
    total += chained ? 1 : 1 + nesting;
    nested(node.condition, nesting);
    nested(node.whenTrue, nesting + 1);
    nested(node.whenFalse, ts.isConditionalExpression(node.whenFalse) ? nesting : nesting + 1);
  };
  const visit = (node: ts.Node, nesting: number): void => {
    if (node !== fn && (ts.isFunctionLike(node) || ts.isClassLike(node))) return;
    if (ts.isIfStatement(node)) return ifStatement(node, nesting);
    if (ts.isConditionalExpression(node)) return conditional(node, nesting);
    if (ts.isSwitchStatement(node)) {
      total += 1 + nesting;
      nested(node.expression, nesting);
      nested(node.caseBlock, nesting + 1);
      return;
    }
    if (ts.isIterationStatement(node, false)) {
      total += 1 + nesting;
      ts.forEachChild(node, (child) => visit(child, child === node.statement ? nesting + 1 : nesting));
      return;
    }
    if (ts.isCatchClause(node)) {
      total += 1 + nesting;
      nested(node.block, nesting + 1);
      return;
    }
    if (ts.isBinaryExpression(node) && EITHER_OPERATORS.has(node.operatorToken.kind)) {
      // One for each run of the same operator: `a && b && c` is one, `a && b || c` two
      const parent = node.parent;
      if (!(ts.isBinaryExpression(parent) && parent.operatorToken.kind === node.operatorToken.kind)) total += 1;
    } else if (ts.isBreakOrContinueStatement(node) && node.label) {
      total += 1;
    }
    ts.forEachChild(node, (child) => visit(child, nesting));
  };
  ts.forEachChild(fn, (child) => visit(child, 0));
  return total;
}

function isExported(node: ts.Node): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return true;
  // `export const x = () => …`
  let p: ts.Node | undefined = node.parent;
  while (p && (ts.isVariableDeclaration(p) || ts.isVariableDeclarationList(p))) p = p.parent;
  if (p && ts.isVariableStatement(p)) {
    return !!ts.getModifiers(p)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  }
  return false;
}

function isAsyncFn(node: ts.Node): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return !!mods?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
}

/** Resolve the provider an LLM call or client most likely belongs to from the file's imports. */
function providerForIdentifier(id: string | undefined, importedFrom: Map<string, string>): LlmProvider | undefined {
  if (!id) return undefined;
  const spec = importedFrom.get(id);
  if (!spec) return undefined;
  return PROVIDER_MODULES.find(([re]) => re.test(spec))?.[1];
}

/**
 * A handler that only stops the event (`e => e.stopPropagation()`): a guard
 * that keeps clicks on its children from reaching a parent, not a control
 * anyone activates, so it needs no keyboard equivalent.
 */
function onlyStopsEvent(attr: ts.JsxAttribute): boolean {
  const handler = attr.initializer && ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : undefined;
  if (!handler || !(ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))) return false;
  const calls: Array<ts.Node | undefined> = ts.isBlock(handler.body)
    ? handler.body.statements.map((st) => (ts.isExpressionStatement(st) ? st.expression : undefined))
    : [handler.body];
  return calls.length > 0 && calls.every((c) => c !== undefined && ts.isCallExpression(c) && c.arguments.length === 0
    && ts.isPropertyAccessExpression(c.expression) && /^(stopPropagation|stopImmediatePropagation|preventDefault)$/.test(c.expression.name.text));
}

const IN_MEMORY_URL = /^\s*['"`](data|blob):|\.toDataURL\s*\(|\bURL\.createObjectURL\s*\(/;
const IN_MEMORY_URL_NAME = /^(data|blob|object)_?ur[li]$/i;

/**
 * Whether a fetch argument is a URL that never leaves the process: a `data:`
 * or `blob:` URL, written out or held in a variable made from one (a
 * canvas's toDataURL, URL.createObjectURL). Fetching it decodes memory; there
 * is no network call to time out.
 */
function isInMemoryUrl(arg: ts.Expression | undefined): boolean {
  if (!arg) return false;
  if (IN_MEMORY_URL.test(arg.getText())) return true;
  if (!ts.isIdentifier(arg)) return false;
  if (IN_MEMORY_URL_NAME.test(arg.text)) return true;
  // The variable's declaration in an enclosing block
  for (let n: ts.Node | undefined = arg.parent; n; n = n.parent) {
    if (!ts.isBlock(n) && !ts.isSourceFile(n)) continue;
    for (const st of n.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === arg.text) return !!d.initializer && IN_MEMORY_URL.test(d.initializer.getText());
      }
    }
  }
  return false;
}

/** Calls that return who is signed in: what a privileged query may be tied to. */
const AUTH_CALL = /\b(getUser|getSession|getServerSession|getServerProfile|getServerSideUser|getCurrentUser|currentUser|requireUser|requireAuth|requireSession|getAuth|auth|verifyToken|verifyIdToken|validateRequest)\s*\(/;
/** A key that makes a client bypass row-level security (Supabase's service role). */
const PRIVILEGED_KEY = /SERVICE_ROLE|SERVICE_KEY|serviceRole/;
/** Names a privileged client is commonly imported under. */
const PRIVILEGED_NAME = /^(supabaseAdmin|adminSupabase|supabaseService|serviceSupabase|serviceRoleClient)$/;
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);

/** Whether a string is built at run time (a template with parts, or a concatenation) and reads as SQL. */
function interpolatesSql(a: ts.Expression, isSql: (text: string) => boolean): boolean {
  return (ts.isTemplateExpression(a) || (ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.PlusToken))
    && isDynamicString(a) && isSql(templateText(a));
}

/** Each name a file's import statements bind, with the module it comes from. */
function importedBindings(sf: ts.SourceFile): Map<string, string> {
  const importedFrom = new Map<string, string>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const spec = st.moduleSpecifier.text;
    const clause = st.importClause;
    if (clause?.name) importedFrom.set(clause.name.text, spec);
    const nb = clause?.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) importedFrom.set(nb.name.text, spec);
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) importedFrom.set(el.name.text, spec);
  }
  return importedFrom;
}

/** Whether a model call turns the SDK's telemetry on: the option is set, and not to `isEnabled: false`. */
function tracesItself(props: Map<string, ts.Expression>): boolean {
  const telemetry = props.get('telemetry') ?? props.get('experimental_telemetry');
  return !!telemetry && objectProps(telemetry).get('isEnabled')?.kind !== ts.SyntaxKind.FalseKeyword;
}

/** The names providers give the limit on a model's answer. */
const LIMIT_NAMES = ['max_tokens', 'max_completion_tokens', 'max_output_tokens', 'maxTokens', 'maxOutputTokens'];

/**
 * The limit a model call puts on its answer: a number written in the call, `partial`
 * when one branch of a condition sets it and the other sets nothing, `dynamic` when
 * it cannot be read there, or `absent`.
 */
function answerLimit(params: ts.Expression | undefined): LlmCallFact['maxTokens'] {
  const call = written(params);
  const generation = written(call.set.get('generationConfig') ?? call.set.get('config'));
  const from = [call, generation].find((w) => LIMIT_NAMES.some((n) => w.set.has(n)));
  if (!from) return (params && !ts.isObjectLiteralExpression(params)) || call.unread || generation.unread ? 'dynamic' : 'absent';
  const name = LIMIT_NAMES.find((n) => from.set.has(n))!;
  const limit = from.set.get(name)!;
  if (!ts.isNumericLiteral(limit)) return onOneBranchOnly(limit) ? 'partial' : 'dynamic';
  return from.partly.has(name) ? 'partial' : Number(limit.text);
}

/** Whether the code around a model call checks its answer against a schema, or asks the provider for one. */
function answerChecked(code: string): boolean {
  return /\.(safeParse|parse|parseAsync|safeParseAsync)\s*\(/.test(code.replace(/JSON\.parse\s*\(/g, ''))
    || /zodResponseFormat|zodTextFormat|generateObject|streamObject|\.chat\.completions\.parse|responses\.parse|output_format|json_schema|ajv|validate\(/.test(code);
}

/** Every argument along a call chain: `db.from(t).select(c).eq(k, v)` gives t, c, k and v. */
function chainArguments(call: ts.CallExpression): ts.Expression[] {
  const args: ts.Expression[] = [];
  let x: ts.Expression = call;
  for (;;) {
    x = unwrap(x);
    if (ts.isCallExpression(x)) { appendAll(args, x.arguments); x = x.expression; }
    else if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) x = x.expression;
    else return args;
  }
}

/** Identifiers an expression reads (not property names). */
function variablesReadIn(e: ts.Node): ts.Identifier[] {
  const out: ts.Identifier[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) {
      if (!(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) out.push(n);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(e);
  return out;
}

/** The condition that decides whether a node runs where it is written, when what is above it is one, and whether it runs where that holds. */
function decidedBy(at: ts.Node, above: ts.Node): { condition: ts.Expression; holds: boolean } | undefined {
  if (ts.isIfStatement(above) && above.expression !== at) return { condition: above.expression, holds: above.thenStatement === at };
  if (ts.isConditionalExpression(above) && above.condition !== at) return { condition: above.condition, holds: above.whenTrue === at };
  if (!ts.isBinaryExpression(above) || above.right !== at) return undefined;
  const { kind } = above.operatorToken;
  return kind === ts.SyntaxKind.AmpersandAmpersandToken || kind === ts.SyntaxKind.BarBarToken ? { condition: above.left, holds: kind === ts.SyntaxKind.AmpersandAmpersandToken } : undefined;
}

/** The conditions a statement stands past: `if (!insecure) return …` before it. */
function pastReturns(at: ts.Node, above: ts.Node): ts.Expression[] {
  if (!ts.isBlock(above) && !ts.isSourceFile(above)) return [];
  const here = above.statements.indexOf(at as ts.Statement);
  const before = above.statements.slice(Math.max(0, here - MOST_BEFORE), Math.max(0, here));
  return before.flatMap((st) => {
    const last = ts.isIfStatement(st) ? (ts.isBlock(st.thenStatement) ? st.thenStatement.statements.at(-1) : st.thenStatement) : undefined;
    return last && (ts.isReturnStatement(last) || ts.isThrowStatement(last)) ? [(st as ts.IfStatement).expression] : [];
  });
}

/** Whether a setting asks for certificates not to be checked where this is written: on that side of a condition, past one that returns, or in a function that is the setting. */
function uncheckedByChoice(node: ts.Node, sf: ts.SourceFile): boolean {
  for (let at = node; at.parent; at = at.parent) {
    const decided = decidedBy(at, at.parent);
    if (decided && asksForUnchecked(decided.condition.getText(sf), decided.holds)) return true;
    if (pastReturns(at, at.parent).some((condition) => asksForUnchecked(condition.getText(sf), false))) return true;
    if (ts.isFunctionLike(at) && offersUnchecked(at.name?.getText(sf) ?? keptAs(at)[0] ?? '')) return true;
  }
  return false;
}

export function extractTypeScript(path: string, content: string, kind: ts.ScriptKind = scriptKindOf(path), followed = true): FileFacts {
  const sf = parseSource(path, content, true, kind);
  const module = moduleOfTs(sf);
  const erased = erasedImports(sf, path);
  const out: FileFacts = noFacts();

  const loc = (node: ts.Node): FactLocation => {
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const end = sf.getLineAndCharacterOfPosition(node.getEnd());
    return { file: path, line: start.line + 1, column: start.character + 1, endLine: end.line + 1 };
  };
  const placed = (call: ts.CallExpression): FactLocation => ({ ...loc(call), endColumn: sf.getLineAndCharacterOfPosition(call.getEnd()).character + 1 });
  const snippet = (node: ts.Node): string => node.getText(sf).replace(/\s+/g, ' ').slice(0, 160);
  /** The code of a node (nothing when there is none): see {@link codeText}. */
  const codeOf = (node: ts.Node | undefined, keep: 'code' | 'literals' = 'code'): string => (node ? codeText(node, sf, keep) : '');

  // Identifier → module specifier, for provider/framework attribution.
  const importedFrom = importedBindings(sf);
  const fileProviders = new Set(
    [...importedFrom.values()].flatMap((spec) => PROVIDER_MODULES.filter(([re]) => re.test(spec)).map(([, p]) => p)),
  );
  const frameworkOf = (): HttpFramework => {
    const specs = new Set([...importedFrom.values()].map(packageNameOf));
    if (specs.has('fastify') || specs.has('fastify-plugin')) return 'fastify';
    if (specs.has('hono')) return 'hono';
    if (specs.has('express')) return 'express';
    if ([...specs].some((s) => frameworkOfPackage(s) === 'koa')) return 'koa';
    if (specs.has('@nestjs/common')) return 'nestjs';
    return 'unknown';
  };
  const fw = frameworkOf();
  if (fw !== 'unknown') out.frameworks.add(fw);
  for (const spec of importedFrom.values()) {
    const framework = frameworkOfPackage(packageNameOf(spec));
    if (framework) out.frameworks.add(framework);
  }

  // LLM client bindings created in this file: variable/property name → client fact.
  const clientBindings = new Map<string, LlmClientFact>();

  /** Names this file keeps a module under through `require` or an awaited `import()`, with the module they come from. */
  const loadedFrom = new Map<string, string>();
  const addImport = (spec: string, node: ts.Node, typeOnly: boolean, dynamic: boolean, names: string[] = ['*'], reexport?: Record<string, string>, bindings?: Record<string, string>): void => {
    let kind: ImportFact['kind'];
    let resolved: string | undefined;
    if (spec.startsWith('.') || spec.startsWith('/')) {
      kind = 'relative';
      resolved = posix.normalize(posix.join(posix.dirname(path), spec));
    } else if (isRuntimeModule(spec)) {
      kind = 'builtin';
    } else {
      kind = 'package';
    }
    out.imports.push({
      file: path, specifier: spec, kind, typeOnly, dynamic, names, loc: loc(node),
      ...(reexport ? { reexport } : {}),
      ...(bindings && Object.keys(bindings).length > 0 ? { bindings } : {}),
      // A name no package can have is one the project, its framework or its bundler defines: it names no dependency
      ...(kind === 'package' && isPackageName(packageNameOf(spec)) ? { packageName: packageNameOf(spec) } : {}),
      ...(resolved ? { resolved } : {}),
    });
  };

  const carried = new Carried(sf);
  const urlGuards = new UrlGuards(content, () => ({ text: codeText(sf, sf), from: sf.getStart(sf) }));
  const guards = (fn: ts.Node): boolean => urlGuards.within(fn.getStart(sf), fn.end);
  const scopes: Scope[] = [{ name: '<module>', graphNode: '<module>', tryDepth: 0, loopDepth: 0, async: true, node: undefined, identity: new Map(), answers: new Map(), privileged: [], checksIdentity: false, scopedQuery: false, cleanup: 0 }];
  /** The model calls of this file by id: one learns that its answer is parsed where the parse is found, after the call. */
  const llmCallsById = new Map<string, LlmCallFact>();
  const scope = (): Scope => scopes[scopes.length - 1]!;
  /**
   * What the code of the function being read says to a question, asked of
   * the function once however many of its calls ask: a function of eight
   * thousand calls was read eight thousand times over for each.
   */
  const saidBy = new WeakMap<ts.Node, Map<string, boolean>>();
  const functionSays = (question: string, says: (code: string) => boolean, keep: 'code' | 'literals' = 'code'): boolean => {
    const fn = scope().node;
    if (!fn) return says('');
    let said = saidBy.get(fn);
    if (!said) saidBy.set(fn, said = new Map());
    let yes = said.get(question);
    if (yes === undefined) said.set(question, yes = says(codeOf(fn, keep)));
    return yes;
  };

  /** What a named function does with what it is handed: the parameters it checks, and what it returns that carries none of them. */
  const handedTo = (node: ts.Node, kind: SymbolFact['kind']): Pick<SymbolFact, 'checksHanded' | 'takesBody' | 'handsOn' | 'ownText' | 'guardsUrl' | 'keepsResult'> => {
    if ((kind !== 'function' && kind !== 'method') || !ts.isFunctionLike(node) || ts.isTypeNode(node) || !('body' in node)) return {};
    const fn = node as ts.FunctionLikeDeclaration;
    const checked = checkedParameters(fn);
    const own = ownTextOf(fn, carried.namesHoldingInput(fn));
    return { ...(checked.length > 0 ? { checksHanded: checked } : {}), ...takesBodyOf(fn, fw), ...handsOn(fn), ...(own ? { ownText: own } : {}), ...(fn.body && guards(fn) ? { guardsUrl: true as const } : {}), ...(isCallback(fn) && resultIsKept(fn) ? { keepsResult: true as const } : {}) };
  };

  /** Whether a method is its class's own, `static`: declared so, or held by a field that is. */
  const isOfClass = (node: ts.Node): boolean => [node, node.parent].some((one) => ts.isClassElement(one) && (ts.getCombinedModifierFlags(one) & ts.ModifierFlags.Static) !== 0);

  const pushSymbol = (node: ts.Node, kind: SymbolFact['kind'], name: string, qualified: string, params: number, complexity = kind === 'function' || kind === 'method' ? complexityOf(node) : 0): void => {
    const l = loc(node);
    out.symbols.push({
      id: stableId('symbol', path, qualified),
      kind,
      name,
      qualifiedName: `${path}#${qualified}`,
      loc: l,
      exported: isExported(node),
      async: isAsyncFn(node),
      lineCount: (l.endLine ?? l.line) - l.line + 1,
      complexity,
      parameterCount: params,
      ...(kind === 'method' && isOfClass(node) ? { isStatic: true as const } : {}),
      ...(kind === 'function' || kind === 'method' ? writtenTs(node, name, module, sf) : {}),
      ...handedTo(node, kind),
    });
  };

  /** A callee in a few words: `app.post`, `defineTool`, and for a long chain its two ends (`program.….action`). */
  const shortCallee = (callee: ts.Expression): string => {
    const text = callee.getText(sf).replace(/\s+/g, '');
    if (text.length <= 40 && !text.includes('(')) return text;
    let root: ts.Expression = callee;
    while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root) || ts.isNonNullExpression(root)) root = root.expression;
    const first = ts.isIdentifier(root) ? root.text : root.kind === ts.SyntaxKind.ThisKeyword ? 'this' : '';
    const last = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    return first && last ? `${first}.….${last}` : first || last || 'a call';
  };
  const labelOf = (call: ts.CallExpression): string | undefined => {
    const label = call.arguments.find((a): a is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a));
    return label && label.text.length > 0 && label.text.length <= 60 ? label.text : undefined;
  };

  /**
   * What a function without a name is, in words a finding can carry: what it
   * is handed to, with the name that call was given (`callback of
   * app.post('/orders')`, `callback of defineTool('analyze_project')`, and
   * for a chain the link that names it: `action callback of
   * program.command('analyze')`), the handler of an attribute (`onClick
   * handler`), or simply what it is.
   */
  const describeAnonymous = (node: ts.ArrowFunction | ts.FunctionExpression): string => {
    let p: ts.Node = node.parent;
    while (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isAwaitExpression(p)) p = p.parent;
    if (ts.isCallExpression(p) && p.arguments.some((a) => a === node)) {
      const own = labelOf(p);
      if (own !== undefined) return `callback of ${shortCallee(p.expression)}('${own}')`;
      // a chain: its first link that was given a name says which chain this is (`program.command('analyze')`, whatever options follow)
      let first: { call: ts.CallExpression; name: string } | undefined;
      for (let link: ts.Expression = p.expression; ts.isPropertyAccessExpression(link) || ts.isCallExpression(link); link = link.expression) {
        const named = ts.isCallExpression(link) ? labelOf(link) : undefined;
        if (ts.isCallExpression(link) && named !== undefined) first = { call: link, name: named };
      }
      if (first) {
        const method = ts.isPropertyAccessExpression(p.expression) ? `${p.expression.name.text} ` : '';
        return `${method}callback of ${shortCallee(first.call.expression)}('${first.name}')`;
      }
      return `callback of ${shortCallee(p.expression)}()`;
    }
    if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent)) return `${p.parent.name.getText(sf)} handler`;
    if (ts.isReturnStatement(p)) return `function returned by ${scope().name.replace(/^<module>\.?/, '') || 'the module'}`;
    return 'anonymous function';
  };

  const handledByCatch = (call: ts.CallExpression): boolean => {
    // await x().catch(...) / x().then(a, b) / x().catch()
    let p: ts.Node = call;
    while (p.parent && (ts.isAwaitExpression(p.parent) || ts.isParenthesizedExpression(p.parent))) p = p.parent;
    const parent = p.parent;
    if (parent && ts.isPropertyAccessExpression(parent) && (parent.name.text === 'catch' || parent.name.text === 'finally')) return true;
    if (parent && ts.isPropertyAccessExpression(parent) && parent.name.text === 'then') {
      const thenCall = parent.parent;
      return !!thenCall && ts.isCallExpression(thenCall) && thenCall.arguments.length >= 2;
    }
    return false;
  };

  const recordLlmCall = (call: ts.CallExpression, provider: LlmProvider, api: string): void => {
    const args = call.arguments;
    const params = args[0];
    const props = objectProps(params);
    const modelNode = props.get('model') ?? props.get('modelId');
    let model = stringValue(modelNode);
    // Vercel AI SDK: model: openai('gpt-4o') / anthropic('claude-…')
    if (!model && modelNode && ts.isCallExpression(modelNode)) model = stringValue(modelNode.arguments[0]);
    const maxTokens = answerLimit(params);
    const tempNode = props.get('temperature');
    let timeout: Presence = 'unknown';
    if (optionPresence(args[1], ['timeout', 'signal']) === 'present' || optionPresence(params, ['abortSignal', 'signal']) === 'present') timeout = 'present';
    const recv = ts.isPropertyAccessExpression(call.expression) ? rootIdentifier(call.expression) : undefined;
    const tail = ts.isPropertyAccessExpression(call.expression) ? chainText(call.expression) : undefined;
    const clientKey = tail?.split('.').slice(0, tail.startsWith('this.') ? 2 : 1).join('.');
    const client = (clientKey && clientBindings.get(clientKey)) || (recv && clientBindings.get(recv));
    if (timeout === 'unknown' && client) timeout = client.timeout;
    // The function as written, values included (`type: 'json_schema'` is one), never what its comments say
    const schemaValidated = functionSays('checks the answer', answerChecked, 'literals');
    const id = stableId('llm_call', path, call.getStart(sf));
    // Where the answer goes: the name it is assigned to, or straight into JSON.parse
    const parsedAtOnce = holdAnswer(call, id);
    const fact: LlmCallFact = {
      id,
      provider,
      api,
      ...(model ? { model } : {}),
      modelDynamic: !model,
      maxTokens,
      ...(tempNode && ts.isNumericLiteral(tempNode) ? { temperature: Number(tempNode.text) } : {}),
      stream: /stream/i.test(api) || (props.get('stream')?.kind === ts.SyntaxKind.TrueKeyword) || /\.stream$|Stream$/.test(tail ?? ''),
      usesTools: props.has('tools') || props.has('functions') || props.has('tool_choice'),
      ...(tracesItself(props) ? { telemetry: true as const } : {}),
      timeout,
      handled: scope().tryDepth > 0 || handledByCatch(call),
      unvalidatedJsonParse: parsedAtOnce && !schemaValidated,
      schemaValidated,
      readsUsage: functionSays('reads usage', (code) => /\.usage\b|input_tokens|prompt_tokens|usageMetadata|usage_metadata/.test(code), 'literals'),
      loc: loc(call),
      ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
    };
    llmCallsById.set(id, fact);
    out.llmCalls.push(fact);
  };

  /**
   * A model's answer is followed from its call the way request input is:
   * the name it is assigned to holds it, and so does what is read or built
   * from that name (`res.choices[0].message`, each chunk of a stream, a
   * string the chunks are added to). Returns whether the call's own result
   * is parsed as JSON where it stands (`JSON.parse((await create(…)).text)`).
   */
  const holdAnswer = (call: ts.CallExpression, id: string): boolean => {
    let x: ts.Node = call;
    for (;;) {
      const parent = x.parent;
      if (!parent) return false;
      // What the answer is read through, on the way to where it is kept
      const through = ts.isAwaitExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent)
        || ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === x)
        || (ts.isCallExpression(parent) && parent.expression === x);
      if (through) { x = parent; continue; }
      if (ts.isCallExpression(parent) && isJsonParse(parent) && parent.arguments[0] === x) return true;
      if (ts.isVariableDeclaration(parent) && parent.initializer === x) {
        for (const n of bindingNames(parent.name)) scope().answers.set(n, { from: parent.end, calls: new Set([id]) });
      } else if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === x && ts.isIdentifier(parent.left)) {
        scope().answers.set(parent.left.text, { from: parent.end, calls: new Set([id]) });
      }
      return false;
    }
  };
  const isJsonParse = (call: ts.CallExpression): boolean => chainText(call.expression) === 'JSON.parse';
  /** The model calls whose answers an expression reads, through the names that hold them. */
  const answersReadIn = (e: ts.Node): Set<string> => {
    const calls = new Set<string>();
    if (scope().answers.size === 0) return calls; // most code holds no model's answer: nothing to look for
    for (const identifier of variablesReadIn(e)) {
      const held = scope().answers.get(identifier.text);
      if (held && identifier.getStart(sf) >= held.from) for (const c of held.calls) calls.add(c);
    }
    return calls;
  };
  /** A name now holds what an expression read from a model's answer (added to what it held). */
  const holdsAnswer = (name: string, from: number, calls: ReadonlySet<string>): void => {
    if (calls.size === 0) return;
    const held = scope().answers.get(name);
    scope().answers.set(name, { from: held ? Math.min(held.from, from) : from, calls: new Set([...(held?.calls ?? []), ...calls]) });
  };

  /** Whether an expression reads a name that holds the signed-in identity, or asks for it there. */
  const readsIdentity = (e: ts.Node): boolean => AUTH_CALL.test(codeText(e, sf)) || variablesReadIn(e).some((id) => {
    const from = scope().identity.get(id.text);
    return from !== undefined && id.getStart(sf) >= from;
  });
  /** Whether an expression is the signed-in identity: an auth call's result, or a name holding it, or a property read from one. */
  const isIdentitySource = (e: ts.Expression): boolean => {
    const x = unwrap(e);
    if (ts.isCallExpression(x)) return AUTH_CALL.test(x.expression.getText(sf) + '(');
    let root: ts.Expression = x;
    while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root)) root = unwrap(root.expression);
    if (ts.isCallExpression(root)) return AUTH_CALL.test(root.expression.getText(sf) + '(');
    if (!ts.isIdentifier(root)) return false;
    const from = scope().identity.get(root.text);
    return from !== undefined && root.getStart(sf) >= from;
  };
  /** The values in the text a call is given, whether request input is one, and the function it is made in. */
  const inputIn = (a: ts.Node | undefined | readonly ts.Expression[]): Pick<DangerousCallFact, 'inputDerived' | 'carries' | 'runsIn'> => {
    const carries = distinctValues((Array.isArray(a) ? a : [a]).flatMap((part) => carried.freeInText(part)));
    return { inputDerived: carries.some((v) => !v.parameter), ...(carries.length > 0 ? { carries, runsIn: scope().graphNode } : {}) };
  };
  const guardsUrl = (): boolean => { const fn = scope().node; return fn !== undefined && guards(fn); };
  /** Where the host of an outbound call's URL comes from: the request, or what the function was handed; and whether the function checks it. */
  const targetOrigin = (given: ts.Expression | undefined): Pick<OutboundCallFact, 'targetFromInput' | 'targetGuarded' | 'targetCarries' | 'runsIn'> => {
    const deciding = distinctValues(addressIn(given).flatMap((a) => carried.inText(a)).filter((v) => v.leads));
    const runsIn = scope().graphNode;
    if (deciding.length === 0) return { runsIn };
    return { ...(deciding.some((v) => !v.parameter) ? { targetFromInput: true } : {}), ...(guardsUrl() ? { targetGuarded: true } : {}), targetCarries: deciding, runsIn };
  };
  // Clients that bypass row-level security, by the name they are bound to
  const privilegedClients = new Set<string>();

  /**
   * A function ends: if it compared something with the signed-in identity, its
   * privileged queries (and its closures') are ownership-checked, wherever the
   * comparison stands (a row is fetched, then its owner compared). They pass
   * to the enclosing function, whose own check covers them too.
   */
  const leave = (): void => {
    const done = scopes.pop();
    if (!done) return;
    if (done.checksIdentity) for (const q of done.privileged) q.ownershipChecked = true;
    appendAll(scope().privileged, done.privileged);
  };

  /** The function a fact stands in, when it stands in one. */
  const enclosing = (): { enclosingSymbol?: string } => (scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {});

  // ── Calls between functions (the call graph's part, in ts-calls.ts) ──────
  const calls = new CallRecorder(path, out, loc, (name) => importedFrom.get(name) ?? loadedFrom.get(name));
  const steps: StepReader = { loc, inPlace: (fn, step, runs) => calls.inPlace(fn, step, runs), left: { inFile: MOST_IN_A_FILE } };
  const mounts = new MountRecorder(sf, out, { loc, placed, steps });
  /** The file may make a NestJS application, or say what runs first in one. */
  const saysOfNest = /\b(NestFactory|useGlobal[A-Z]\w+|APP_(PIPE|GUARD|INTERCEPTOR)|applyDecorators|forRoutes|INestApplication|Nest\w+Application)\b/.test(content)
    || (content.includes('@nestjs/') && /\bclass\s+\w+\s+extends\b/.test(content));
  const routes = routeRegistrations({ path, sf, framework: fw, loc, placed, steps, add: (endpoint, handler, on) => { calls.handler(endpoint, handler); mounts.registeredOn(on); out.endpoints.push(endpoint); } });

  // ── Imports ─────────────────────────────────────────────────────────────
  const importStatement = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      addImport(node.moduleSpecifier.text, node, !!node.importClause?.isTypeOnly || erased.has(node), false, importedNames(node), undefined, importBindings(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const passed = reexportedNames(node);
      addImport(node.moduleSpecifier.text, node, node.isTypeOnly, false, [...new Set(Object.values(passed))], passed);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const spec = stringValue(node.moduleReference.expression);
      if (spec) addImport(spec, node, node.isTypeOnly, false);
    }
  };

  // ── Symbols and scopes ──────────────────────────────────────────────────
  /** A class is a symbol, and qualifies what is declared inside it. Returns the qualifier of its members. */
  const classSymbol = (node: ts.ClassDeclaration | ts.ClassExpression, qualifier: string): string => {
    const name = node.name?.text ?? (ts.isVariableDeclaration(node.parent) ? propName(node.parent.name) : undefined);
    if (!name) return qualifier;
    const qualified = qualifier ? `${qualifier}.${name}` : name;
    pushSymbol(node, 'class', name, qualified, 0);
    return qualified;
  };

  /** The name a function is known by (its own, or what it is assigned to) and the kind of symbol that makes it. */
  const functionName = (node: ts.SignatureDeclaration): { name: string | undefined; kind: SymbolFact['kind'] } => {
    if (ts.isFunctionDeclaration(node)) return { name: node.name?.text ?? 'default', kind: 'function' };
    if (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return { name: propName(node.name), kind: 'method' };
    if (ts.isConstructorDeclaration(node)) return { name: 'constructor', kind: 'method' };
    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return { name: undefined, kind: 'function' };
    const p = node.parent;
    if (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) return { name: propName(p.name), kind: 'function' };
    if (ts.isPropertyDeclaration(p)) return { name: propName(p.name), kind: 'method' };
    // handed to a call under its own name: `memo(function Row() { … })`
    if (ts.isFunctionExpression(node) && node.name) return { name: node.name.text, kind: 'function' };
    return { name: scope().node ? undefined : nameInModule(node), kind: 'function' };
  };

  /**
   * The name a module's top level knows a function by that has none of its
   * own: what it is given to other files as (`exports.create = …`, `export
   * default …`), itself or in the hands of the one call that wraps it
   * (`export const create = asyncHandler(async (req, res) => …)`).
   */
  const nameInModule = (node: ts.ArrowFunction | ts.FunctionExpression): string | undefined => {
    const p = node.parent;
    const wraps = ts.isCallExpression(p) && ts.isIdentifier(p.expression) && p.arguments.filter(isCallback).length === 1;
    const [name] = keptAs(wraps ? p : node);
    return name === '*' ? 'default' : name;
  };

  /** An object a module keeps under a name, or gives to whoever loads it: a method called on it is its class's. */
  const keepsObject = (node: ts.NewExpression): void => {
    const of = scope().node ? undefined : calleeRef(node.expression);
    if (of !== undefined) for (const name of keptAs(node)) out.objects.push({ name, of, loc: loc(node) });
  };

  /**
   * A function is a symbol when it has a name, and opens its scope either
   * way. One without a name is measured all the same, and is a symbol when
   * it is complex: an inline route or tool handler is where complexity
   * gathers, and a function nobody named is still one somebody has to change.
   * (Every function without a name as a symbol would be most of the symbols
   * of a repository, nearly all of them one-line callbacks nothing reads.)
   */
  const enterFunction = (node: ts.SignatureDeclaration, qualifier: string): void => {
    const { name, kind } = functionName(node);
    const q = name ? (qualifier ? `${qualifier}.${name}` : name) : `${scope().name}.<anonymous@${loc(node).line}>`;
    if (name) pushSymbol(node, kind, name, q, node.parameters.length);
    else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const l = loc(node);
      const complexity = complexityOf(node);
      if (calls.isStep(node) || isComplexFunction({ kind: 'function', complexity, lineCount: (l.endLine ?? l.line) - l.line + 1 })) {
        pushSymbol(node, 'function', `${describeAnonymous(node)} at line ${l.line}`, q, node.parameters.length, complexity);
      }
    }
    // The call graph counts a function written in place as part of what encloses it, unless it answers a route
    const graphNode = calls.entered(node, q, Boolean(name), scope().graphNode);
    if (graphNode === q) carried.entered(node, q);
    // A closure reads what its enclosing function holds: request input and the signed-in identity carry in
    scopes.push({ name: q, graphNode, tryDepth: 0, loopDepth: 0, async: isAsyncFn(node), node, identity: new Map(scope().identity), answers: new Map(scope().answers), privileged: [], checksIdentity: false, scopedQuery: scope().scopedQuery, cleanup: 0 });
  };

  // ── Control flow ────────────────────────────────────────────────────────
  /** A try statement is walked part by part: each part knows whether an error is being caught or handled around it. */
  const tryStatement = (node: ts.TryStatement, qualifier: string): void => {
    scope().tryDepth++;
    visit(node.tryBlock, qualifier);
    scope().tryDepth--;
    if (node.catchClause) catchClause(node.catchClause, qualifier);
    if (node.finallyBlock) {
      scope().cleanup++;
      visit(node.finallyBlock, qualifier);
      scope().cleanup--;
    }
  };

  /**
   * Whether all that is tried is one question that fails to say no: whether
   * a text is an address, a number, a pattern, or a file of settings is
   * there that need not be (`loadEnvFile()`). The code goes on with the answer.
   */
  const onlyAsks = (block: ts.Block): boolean => {
    const [only, ...more] = block.statements;
    if (!only || more.length > 0) return false;
    let asked = ts.isExpressionStatement(only) ? only.expression : ts.isVariableStatement(only) ? only.declarationList.declarations[0]?.initializer : undefined;
    while (asked && (ts.isAwaitExpression(asked) || ts.isParenthesizedExpression(asked) || (ts.isBinaryExpression(asked) && asked.operatorToken.kind === ts.SyntaxKind.EqualsToken))) asked = ts.isBinaryExpression(asked) ? asked.right : asked.expression;
    if (!asked || !(ts.isCallExpression(asked) || ts.isNewExpression(asked))) return false;
    return /^((process\.)?loadEnvFile|BigInt|URL|RegExp|decodeURI(Component)?|atob)$/.test(asked.expression.getText(sf));
  };

  const catchClause = (clause: ts.CatchClause, qualifier: string): void => {
    // An empty catch that carries a comment is a documented, deliberate choice.
    const commented = /\/\/|\/\*/.test(clause.block.getText(sf));
    if (clause.block.statements.length === 0 && !commented && !(ts.isTryStatement(clause.parent) && onlyAsks(clause.parent.tryBlock))) {
      out.errorHandling.push({ kind: 'empty_catch', loc: loc(clause), ...enclosing() });
    }
    const handles = handlesCaughtError(clause, sf);
    if (handles) scope().cleanup++;
    visit(clause, qualifier);
    if (handles) scope().cleanup--;
  };

  /**
   * An await inside a loop whose iterations could run together. `for await`
   * is intentional sequencing, and while/do loops are usually polling or
   * pagination: only for/for-of/for-in whose iterations are independent are
   * parallelisable, and only over more than a few items (three awaits over a
   * written-out list gain nothing). A loop that only waits between its
   * iterations (a pause, a turn given to the runtime) awaits no work, and
   * one that asks a person puts one question at a time.
   */
  const awaitInLoop = (node: ts.ForStatement | ts.ForOfStatement | ts.ForInStatement): void => {
    const forAwait = ts.isForOfStatement(node) && !!node.awaitModifier;
    // a list written out in the loop, however it is typed (`[a, b] as const`)
    const listed = ts.isForOfStatement(node) ? unwrap(node.expression) : undefined;
    const fewItems = !!listed && ts.isArrayLiteralExpression(listed) && listed.elements.length <= 3 && !listed.elements.some(ts.isSpreadElement);
    if (forAwait || fewItems || !awaitsIterationWork(node) || !iterationsIndependent(node) || asksAPerson(node)) return;
    out.performance.push({ kind: 'await_in_loop', detail: snippet(node).slice(0, 80), loc: loc(node), ...enclosing() });
  };

  // A wait or retry bounded by a count of tries, that sleeps and can stop early, and gives up without saying so
  const silentWait = (node: ts.ForStatement | ts.WhileStatement | ts.DoStatement): void => {
    const condition = ts.isForStatement(node) ? node.condition : node.expression;
    if (!condition) return;
    const counter = countedBy(condition);
    if (!counter) return;
    // Counted: the condition compares a variable the loop steps, with a bound
    const steps = (ts.isForStatement(node) && node.incrementor ? node.incrementor.getText(sf) : '') + node.statement.getText(sf);
    if (!new RegExp(`(\\+\\+\\s*${counter}\\b|\\b${counter}\\s*(\\+\\+|\\+=))`).test(steps)) return;
    const body = node.statement.getText(sf);
    // It waits: it sleeps between tries
    if (!/\bawait\b/.test(body) || !/\bsetTimeout\b|\b(sleep|delay|wait|pause|backoff|waitForTimeout)\s*\(/.test(body)) return;
    // It is a wait, not paced work: it can stop before the count (a condition beside the count, or a way out of the body)
    const stopsEarly = /&&|\|\|/.test(condition.getText(sf)) || /\b(break|return)\b/.test(body);
    if (!stopsEarly || goesThroughAList(condition, counter, node.statement)) return;
    // Running out can say so inside (an exit on a condition of the count: the last try throws or returns its result), or after the loop
    if (endsOnLastTry(node.statement, counter)) return;
    // What it waited for is checked within the next few statements (a cleanup can come first)
    const tested = condition.getText(sf);
    if (statementsAfter(node, 3).some((s) => saysItRanOut(s, tested))) return;
    out.errorHandling.push({ kind: 'silent_wait', loc: loc(node), ...enclosing() });
  };

  // ── Calls ───────────────────────────────────────────────────────────────
  // require('x') / import('x')
  const moduleLoad = ({ call, callee }: CallSite): void => {
    const dynamic = callee.kind === ts.SyntaxKind.ImportKeyword;
    const required = ts.isIdentifier(callee) && callee.text === 'require' && call.arguments.length === 1;
    if (!required && !dynamic) return;
    const spec = stringValue(call.arguments[0]);
    if (!spec) return;
    const bindings = loadBindings(call);
    for (const name of Object.keys(bindings)) loadedFrom.set(name, spec);
    addImport(spec, call, false, dynamic, takenFrom(call), undefined, bindings);
  };

  // Outbound HTTP
  const fetchCall = (call: ts.CallExpression, own: boolean): void => {
    const url = call.arguments[0];
    const opts = call.arguments[1];
    // `fetch(...args)`: what it is given is not written here
    const timeout = call.arguments.some(ts.isSpreadElement) ? 'unknown' : optionPresence(opts, ['signal']);
    const target = stringValue(url) ?? (url && ts.isTemplateExpression(url) ? url.head.text : undefined);
    out.outbound.push({
      id: stableId('outbound', path, call.getStart(sf)), api: 'fetch', ...(own ? { own: true as const } : {}), ...(target ? { target } : {}), timeout,
      handled: scope().tryDepth > 0 || handledByCatch(call), ...targetOrigin(url), loc: loc(call),
      ...enclosing(),
    });
  };

  const axiosCall = (call: ts.CallExpression, text: string): void => {
    const first = call.arguments[0];
    const cfg = text === 'axios' ? first : call.arguments[text.endsWith('get') || text.endsWith('delete') || text.endsWith('head') ? 1 : 2];
    const timeout = call.arguments.some(ts.isSpreadElement) ? 'unknown' : optionPresence(cfg, ['timeout', 'signal']);
    const target = text === 'axios' ? stringValue(objectProps(first).get('url')) : stringValue(first);
    out.outbound.push({
      id: stableId('outbound', path, call.getStart(sf)), api: 'axios', ...(target ? { target } : {}), timeout,
      handled: scope().tryDepth > 0 || handledByCatch(call), ...targetOrigin(first), loc: loc(call),
      ...enclosing(),
    });
  };

  /** A request made with another client: where it goes is read; what it sets for time is not. */
  const otherClientCall = (call: ts.CallExpression): void => {
    const api = httpClientOf(call, sf);
    if (!api) return;
    const target = addressIn(call.arguments[0]).map((a) => stringValue(a)).find((s) => s !== undefined);
    out.outbound.push({
      id: stableId('outbound', path, call.getStart(sf)), api, ...(target ? { target } : {}), timeout: 'unknown',
      handled: scope().tryDepth > 0 || handledByCatch(call), ...targetOrigin(call.arguments[0]), loc: loc(call), ...enclosing(),
    });
  };

  /** Whether the file declares the `fetch` it calls; one it imports from the project is told once imports are resolved. */
  const declaresFetch = (callee: ts.Identifier): boolean => {
    const own = declarationOf(callee);
    return own !== undefined && (ts.isFunctionDeclaration(own) || (ts.isVariableDeclaration(own) && isCallback(own.initializer)));
  };

  const outboundRequest = ({ call, callee, text }: CallSite): void => {
    const fetches = text === 'fetch' || (text !== undefined && /^(globalThis|global|window|self)\.fetch$/.test(text));
    if (fetches && !isInMemoryUrl(call.arguments[0])) fetchCall(call, ts.isIdentifier(callee) && declaresFetch(callee));
    else if (text && /^axios(\.(get|post|put|patch|delete|head|request))?$/.test(text) && (importedFrom.get('axios') ?? loadedFrom.get('axios'))) axiosCall(call, text);
    else otherClientCall(call);
  };

  // LLM calls
  /**
   * A call that ends like a known SDK's (`.messages.create`), attributed only when the file uses an LLM SDK or a known
   * client, or the call says which model it asks. Others end the same way: an SMS (`twilio.messages.create({ to, body })`)
   * and a message added to a thread of OpenAI's ask no model, and name none.
   */
  const sdkModelCall = ({ call, callee }: CallSite, text: string, chain: (typeof LLM_CHAINS)[number]): void => {
    const names = optionPresence(call.arguments[0], ['model', 'modelId']);
    if (chain.namesModel && (names === 'absent' || /\.threads\./.test(text))) return;
    const recv = rootIdentifier(callee);
    const binding = recv ? clientBindings.get(recv) ?? clientBindings.get(text.split('.').slice(0, 2).join('.')) : undefined;
    const provider = binding?.provider ?? providerForIdentifier(recv, importedFrom)
      ?? (fileProviders.size === 1 ? [...fileProviders][0] : undefined) ?? chain.provider;
    // Where neither the client nor the file says whose it is, the call does
    if (!provider || !(binding || fileProviders.size > 0 || (chain.provider !== undefined && chain.namesModel && names === 'present'))) return;
    recordLlmCall(call, provider, chain.api);
  };

  const modelCall = (site: CallSite): void => {
    const { call, callee, text } = site;
    if (!text) return;
    const chain = LLM_CHAINS.find((c) => c.re.test(text));
    if (chain) sdkModelCall(site, text, chain);
    else if (ts.isIdentifier(callee) && VERCEL_AI_FUNCS.has(callee.text) && importedFrom.get(callee.text) === 'ai') recordLlmCall(call, 'vercel_ai', callee.text);
    else if ((text === 'ollama.chat' || text === 'ollama.generate') && fileProviders.has('ollama')) recordLlmCall(call, 'ollama', text);
  };

  // Dangerous calls
  /** Variables that hold SQL, with where a value was last written into it: `const sql = `select … ${sort}``, `sql += ` order by ${sort}``. */
  const sqlKept = new Map<Binding | undefined, ts.Node>();
  const keepsSql = (binding: Binding | undefined, text: ts.Expression, where: ts.Node): void => {
    if (binding && (sqlKept.has(binding) ? carried.inText(text).length > 0 : runsAsSql(templateText(text)))) sqlKept.set(binding, where);
  };
  /** The SQL an argument is, where it is built: written in place, or kept in a variable first and then told by what is known to be written into it. */
  const sqlIn = (a: ts.Expression, call: ts.Node = a, isSql = runsAsSql): ts.Node | undefined => (interpolatesSql(a, isSql) ? call : ts.isIdentifier(a) && carried.inText(a).length > 0 ? sqlKept.get(declarationOf(a)) : undefined);

  const queryCall = (call: ts.CallExpression): void => {
    const run = queryRun(call);
    if (!run) return;
    const values = inputIn(run.text);
    const built = sqlIn(run.text, call, run.database ? runsAsSql : holdsSql) ?? (run.piece && run.database && values.carries ? call : undefined);
    // Where its text is written is where it is fixed
    if (built) out.dangerous.push({ kind: 'sql_interpolation', dynamic: true, ...values, snippet: snippet(built), loc: loc(built) });
    else if (run.database && values.carries?.some((v) => v.itself && !v.through)) out.dangerous.push({ kind: 'sql_handed', dynamic: true, ...values, snippet: snippet(call), loc: loc(call) });
  };

  const dangerousCall = ({ call, callee }: CallSite): void => {
    const a0 = call.arguments[0];
    if (ts.isIdentifier(callee) && callee.text === 'eval') {
      out.dangerous.push({ kind: 'eval', ...madeAsItRuns(a0), ...inputIn(a0), snippet: snippet(call), loc: loc(call) });
    }
    const command = commandRun(call, sf);
    if (command) {
      const values = inputIn(command.parts);
      if (command.kind === 'child_process_exec' || values.carries) out.dangerous.push({ kind: command.kind, ...madeAsItRuns(command.parts[0], isOwnText), ...values, snippet: snippet(call), loc: loc(call) });
    }
    queryCall(call);
  };

  /** Whether a name is a parameter: what it holds comes from whoever calls. */
  const isHandedOver = (e: ts.Expression): boolean => {
    const x = unwrap(e);
    const binding = ts.isIdentifier(x) ? declarationOf(x) : undefined;
    return binding !== undefined && parameterFor(binding) !== undefined;
  };

  // What a server runs on requests beside its routes
  const requestHook = ({ call, callee, last }: CallSite): void => {
    if (!ts.isPropertyAccessExpression(callee) || !last) return;
    // One made where it is used goes by the name its chain is kept under, or its maker's
    const recv = madeInPlace(callee.expression) ? routerOf(callee.expression).router?.replace(/@\d+$/, '') : rootIdentifier(callee);
    // The router its binding shows, or one the file's framework makes and its name says it is
    const framework = routerFramework(callee.expression) ?? (recv && fw !== 'unknown' && fw !== 'nestjs' && ROUTER_RECEIVER.test(recv) ? fw : undefined);
    if (recv && framework) {
      calls.hook(call, recv, last, framework);
      mounts.call(call, callee.expression, last, framework);
    } else if (recv && fw === 'unknown' && ROUTER_RECEIVER.test(recv) && isHandedOver(callee.expression)) {
      // A file that is handed the router may import nothing of its framework: it is what the methods say
      mounts.call(call, callee.expression, last, ['addHook', 'register', 'decorate'].includes(last) ? 'fastify' : 'unknown');
    }
  };

  // Empty .catch(() => {}), except a best-effort cleanup while an error is handled or in finally
  const emptyCatchHandler = ({ call, last }: CallSite): void => {
    if (last !== 'catch' || call.arguments.length !== 1 || scope().cleanup !== 0) return;
    const h = call.arguments[0]!;
    if ((ts.isArrowFunction(h) || ts.isFunctionExpression(h)) && ts.isBlock(h.body) && h.body.statements.length === 0 && !/\/\/|\/\*/.test(h.body.getText(sf))) {
      out.errorHandling.push({ kind: 'empty_catch', loc: loc(call), ...enclosing() });
    }
  };

  // Env vars: Deno.env.get('X')
  const denoEnvRead = ({ call, text }: CallSite): void => {
    if (text !== 'Deno.env.get') return;
    const name = stringValue(call.arguments[0]);
    if (name) out.envVars.push({ name, hasDefault: hasDefaultValue(call), loc: loc(call) });
  };

  /** Everything a call says, in the order its facts are recorded. */
  const call = (node: ts.CallExpression): void => {
    // JSON.parse(<what a model answered>): the call that answered has its output parsed, validated or not
    if (isJsonParse(node) && node.arguments[0]) {
      for (const id of answersReadIn(node.arguments[0])) {
        const answered = llmCallsById.get(id);
        if (answered && !answered.schemaValidated) answered.unvalidatedJsonParse = true;
      }
    }
    const callee = node.expression;
    const site: CallSite = {
      call: node, callee, text: chainText(callee),
      last: ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : undefined,
    };
    moduleLoad(site);
    routes(site);
    outboundRequest(site);
    modelCall(site);
    dangerousCall(site);
    requestHook(site);
    mounts.handed(node, fw);
    if (followed) {
      calls.call(node, scope());
      calls.handsOn(node, scope(), carried, { guardsUrl, sqlIn: (a) => { const built = sqlIn(a); return built && { text: snippet(built), loc: loc(built) }; } });
    }
    emptyCatchHandler(site);
    denoEnvRead(site);
  };

  // ── new X(…): LLM clients, new Function ─────────────────────────────────
  /** The name a new client is bound to: a variable, a property, or what it is assigned to. */
  const boundTo = (node: ts.NewExpression): string | undefined => {
    const p = node.parent;
    if (ts.isVariableDeclaration(p)) return propName(p.name);
    if (ts.isPropertyDeclaration(p)) return `this.${propName(p.name)}`;
    if (ts.isBinaryExpression(p) && ts.isPropertyAccessExpression(p.left)) return chainText(p.left);
    return undefined;
  };

  const llmClient = (node: ts.NewExpression, provider: LlmProvider): void => {
    const opts = node.arguments?.[0];
    const props = objectProps(opts);
    const retries = props.get('maxRetries');
    const timeout = optionPresence(opts, ['timeout', 'httpOptions']);
    const binding = boundTo(node);
    const fact: LlmClientFact = {
      id: stableId('llm_client', path, node.getStart(sf)), provider, timeout, loc: loc(node),
      ...(binding ? { binding } : {}),
      ...(retries && ts.isNumericLiteral(retries) ? { maxRetries: Number(retries.text) } : {}),
    };
    out.llmClients.push(fact);
    if (binding) clientBindings.set(binding, fact);
  };

  const construction = (node: ts.NewExpression): void => {
    const cls = ts.isIdentifier(node.expression) ? node.expression.text
      : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : undefined;
    if (cls === 'Function') {
      const lastArg = node.arguments?.[node.arguments.length - 1];
      out.dangerous.push({ kind: 'new_function', ...madeAsItRuns(lastArg), ...inputIn(lastArg), snippet: snippet(node), loc: loc(node) });
    }
    // A known client class imported from a known SDK module.
    const fromModule = cls ? providerForIdentifier(cls, importedFrom) : undefined;
    const mapped = cls ? CLIENT_CLASSES[cls] : undefined;
    if (fromModule && mapped) llmClient(node, mapped === 'azure_openai' ? mapped : fromModule);
  };

  /** The variables the file gives a value it works out. */
  const workedOut = new Set<EnvVarFact>();

  // ── Environment and unsafe writes ───────────────────────────────────────
  // process.env.X / process.env['X'] / import.meta.env.X
  const environmentRead = (node: ts.PropertyAccessExpression | ts.ElementAccessExpression): void => {
    const objText = chainText(node.expression);
    const assigned = ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    if (objText === 'process.env' || objText === 'import.meta.env') {
      const name = ts.isPropertyAccessExpression(node) ? node.name.text : stringValue(node.argumentExpression);
      if (name) {
        const variable: EnvVarFact = { name, hasDefault: assigned ? false : hasDefaultValue(node), loc: loc(node), ...(assigned ? { sets: true as const } : {}) };
        out.envVars.push(variable);
        if (assigned && !isWrittenText((node.parent as ts.BinaryExpression).right)) workedOut.add(variable);
      }
    }
    if (objText === 'process.env' && ts.isPropertyAccessExpression(node) && node.name.text === 'NODE_TLS_REJECT_UNAUTHORIZED'
      && ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && stringValue(node.parent.right) === '0' && !uncheckedByChoice(node, sf)) {
      out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node.parent), loc: loc(node.parent) });
    }
  };

  const unsafeWrite = (node: ts.Node): void => {
    // x.innerHTML = nonLiteral
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && (node.left.name.text === 'innerHTML' || node.left.name.text === 'outerHTML')) {
      const made = madeAsItRuns(node.right, isSafeMarkup);
      const element = elementMade(node.left.expression);
      if (made.dynamic) out.dangerous.push({ kind: 'inner_html', ...made, ...(element ? { element } : {}), ...inputIn(node.right), snippet: snippet(node), loc: loc(node) });
    }
    // rejectUnauthorized: false
    if (ts.isPropertyAssignment(node) && propName(node.name) === 'rejectUnauthorized' && node.initializer.kind === ts.SyntaxKind.FalseKeyword && !uncheckedByChoice(node, sf)) {
      out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node), loc: loc(node) });
    }
  };

  // ── What names hold: request input, a model's answer, the signed-in identity ──
  const declared = (node: ts.VariableDeclaration, init: ts.Expression): void => {
    const names = bindingNames(node.name);
    // const message = res.choices[0].message: what is read from a model's answer is still its answer
    const answered = answersReadIn(init);
    for (const n of names) holdsAnswer(n, node.end, answered);
    // The identity is the auth call's result and what is read straight from it (user, user.id, profile.user_id),
    // never data that merely contains it: rows built with the user's id still name what the request chose
    if (isIdentitySource(init)) {
      for (const n of names) scope().identity.set(n, node.end);
    }
    const created = unwrap(init);
    if (ts.isCallExpression(created) && /^create\w*Client$/.test(chainText(created.expression)?.split('.').pop() ?? '') && PRIVILEGED_KEY.test(created.arguments.map((a) => codeText(a, sf, 'literals')).join(' '))) {
      for (const n of names) privilegedClients.add(n);
    }
  };

  const assigned = (node: ts.BinaryExpression): void => {
    if (!ts.isIdentifier(node.left)) return;
    const operator = node.operatorToken.kind;
    // text = res.content, text += chunk.delta: the name holds the answer from here on
    if (operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.PlusEqualsToken) {
      holdsAnswer(node.left.text, node.end, answersReadIn(node.right));
    }
  };

  const iterated = (node: ts.ForOfStatement | ts.ForInStatement): void => {
    carried.iterated(node);
    if (!ts.isVariableDeclarationList(node.initializer)) return;
    // for await (const chunk of stream): each piece of an answer is the answer
    if (ts.isForOfStatement(node)) {
      const answered = answersReadIn(node.expression);
      for (const d of node.initializer.declarations) for (const n of bindingNames(d.name)) holdsAnswer(n, d.getStart(sf), answered);
    }
  };

  /** list.push(x): the list holds what x holds, request input, what the function was handed or a model's answer. */
  const appended = (node: ts.CallExpression, list: ts.Identifier): void => {
    carried.appended(list, node.arguments);
    for (const a of node.arguments) holdsAnswer(list.text, node.end, answersReadIn(a));
  };

  /** The item a callback is given is what its receiver holds of a model's answer: `chunks.map((chunk) => …)`, `res.then((message) => …)`. */
  const callbackItem = (method: string, receiver: ts.Expression, callback: ts.ArrowFunction | ts.FunctionExpression): void => {
    if (!HANDS_ITEMS.has(method) && method !== 'then') return;
    const item = callback.parameters[method === 'reduce' ? 1 : 0];
    if (item) for (const n of bindingNames(item.name)) holdsAnswer(n, item.getStart(sf), answersReadIn(receiver));
  };

  // A query through a privileged client, read once at the outermost call of its chain
  const privilegedQuery = (node: ts.CallExpression, callee: ts.PropertyAccessExpression): void => {
    const root = rootIdentifier(callee);
    const outermost = !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node);
    if (!root || !outermost || !(privilegedClients.has(root) || PRIVILEGED_NAME.test(root))) return;
    if (!/\.(from|rpc|storage)\b|\.auth\.admin\b/.test(chainText(callee) ?? callee.getText(sf))) return;
    const args = chainArguments(node);
    const query: DangerousCallFact = {
      kind: 'privileged_query', dynamic: false, inputDerived: args.some((a) => carried.readsInput(a)),
      signedIn: functionSays('asks who is signed in', (code) => AUTH_CALL.test(code)), scopedToUser: args.some((a) => readsIdentity(a)),
      // An earlier query tied to the user looked the rows up as theirs; a comparison with the identity is learned when the function ends
      ...(scope().scopedQuery ? { ownershipChecked: true } : {}),
      snippet: snippet(node), loc: loc(node),
    };
    out.dangerous.push(query);
    scope().privileged.push(query);
    if (query.scopedToUser) scope().scopedQuery = true;
  };

  const methodCall = (node: ts.CallExpression, callee: ts.PropertyAccessExpression): void => {
    const method = callee.name.text;
    const receiver = callee.expression;
    if ((method === 'push' || method === 'unshift') && ts.isIdentifier(receiver)) appended(node, receiver);
    const callback = node.arguments[0];
    if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) callbackItem(method, receiver, callback);
    privilegedQuery(node, callee);
  };

  // ── Secrets written in the code ─────────────────────────────────────────
  const weakSecret = (node: ts.VariableDeclaration | ts.PropertyAssignment, init: ts.Expression): void => {
    const name = propName(node.name);
    if (!name) return;
    // token = Math.random()…
    if (TOKENISH_NAME.test(name) && /Math\.random\s*\(/.test(codeText(init, sf))) {
      out.dangerous.push({ kind: 'insecure_random_token', dynamic: false, inputDerived: false, snippet: snippet(node), loc: loc(node) });
    }
    // const password = "literal"
    const lit = stringValue(init);
    if (lit && assignsSecret(name, lit)) {
      out.secrets.push({ kind: 'password_assignment', preview: redact(lit), loc: loc(node) });
    }
  };

  // ── JSX ─────────────────────────────────────────────────────────────────
  const jsx = (node: ts.JsxSelfClosingElement | ts.JsxOpeningElement): void => {
    const tag = node.tagName.getText(sf);
    const attrs = new Map<string, ts.JsxAttribute>();
    let spread = false;
    for (const a of node.attributes.properties) {
      if (ts.isJsxSpreadAttribute(a)) spread = true;
      else if (ts.isJsxAttribute(a)) attrs.set(a.name.getText(sf), a);
    }
    if (attrs.has('dangerouslySetInnerHTML')) {
      const html = attrs.get('dangerouslySetInnerHTML')?.initializer;
      // `{{ __html: … }}`: text written in the code (a constant script, a literal) carries no data into the page, nor does what was made safe
      const handed = html && ts.isJsxExpression(html) ? html.expression : undefined;
      const markup = handed && markupHanded(handed);
      const made = markup ? madeAsItRuns(markup, isSafeMarkup) : { dynamic: true };
      out.dangerous.push({ kind: 'dangerously_set_inner_html', ...made, ...(/^[a-z]/.test(tag) ? { element: tag } : {}), ...inputIn(made.dynamic ? markup ?? handed : undefined), snippet: snippet(node), loc: loc(node) });
    }
    // Attributes spread in may carry what is looked for: nothing is said about the element
    if (spread) return;
    if (tag === 'img' && !attrs.has('alt')) out.accessibility.push({ kind: 'img_without_alt', element: tag, loc: loc(node) });
    if (tag === 'a' && !attrs.has('href')) out.accessibility.push({ kind: 'anchor_without_href', element: tag, loc: loc(node) });
    const keyboard = attrs.has('role') || attrs.has('onKeyDown') || attrs.has('onKeyUp') || attrs.has('onKeyPress');
    if (NON_INTERACTIVE.has(tag) && attrs.has('onClick') && !onlyStopsEvent(attrs.get('onClick')!) && !keyboard) {
      out.accessibility.push({ kind: 'click_on_non_interactive', element: tag, loc: loc(node) });
    }
  };

  /** What each function the call graph counts gives back of what it was handed, by the name it knows it by. */
  const givenBack = new Map<string, CarriedValue[]>();
  const returned = (value: ts.Expression | undefined): void => {
    const { name, graphNode } = scope();
    // A callback's return is its own, not that of the function it is written in
    if (!value || name !== graphNode) return;
    const own = carried.of(value).filter((v) => v.parameter?.of === graphNode);
    for (const v of own) addUnder(givenBack, graphNode, v);
  };

  /** What a declaration or an assignment gives a name, known once what it is given has been read. */
  const given = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      carried.declared(node);
      if (ts.isIdentifier(node.name)) keepsSql(node, node.initializer, node);
    } else if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
      carried.assigned(node);
      if (ts.isIdentifier(node.left)) keepsSql(declarationOf(node.left), node.right, node);
    }
  };

  /** What one node says. The order is the order its facts are recorded in. */
  const read = (node: ts.Node): void => {
    if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) awaitInLoop(node);
    if (ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) silentWait(node);
    if (ts.isCallExpression(node)) call(node);
    if (ts.isNewExpression(node)) {
      construction(node);
      keepsObject(node);
      if (followed) {
        calls.call(node, scope());
        calls.handsOn(node, scope(), carried, { guardsUrl, sqlIn: (a) => { const built = sqlIn(a); return built && { text: snippet(built), loc: loc(built) }; } });
      }
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) environmentRead(node);
    unsafeWrite(node);
    if (ts.isVariableDeclaration(node) && node.initializer) declared(node, node.initializer);
    if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node) || ts.isBinaryExpression(node)) calls.kept(node);
    if (ts.isBinaryExpression(node)) assigned(node);
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) iterated(node);
    if (ts.isReturnStatement(node)) returned(node.expression);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) methodCall(node, node.expression);
    // row.user_id !== profile.user_id, user.role === 'admin': the function decides by who is signed in
    if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind) && (isIdentitySource(node.left) || isIdentitySource(node.right))) {
      scope().checksIdentity = true;
    }
    if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer) weakSecret(node, node.initializer);
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) jsx(node);
    if (saysOfNest) nestApplication(node, steps, out);
    if ((ts.isCallExpression(node) || ts.isArrayLiteralExpression(node)) && !scope().node) appendAll(out.keptSteps, keptSteps(node, steps));
  };

  /** The walk: a declaration names what is inside it, a function opens a scope, and every node is read before its children. */
  /** What a declaration names: the qualifier of what is inside it, and whether it opened a function's scope. */
  const declares = (node: ts.Node, qualifier: string): { inside: string; opened: boolean } => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) return { inside: classSymbol(node, qualifier), opened: false };
    if (ts.isInterfaceDeclaration(node)) pushSymbol(node, 'interface', node.name.text, node.name.text, 0);
    else if (ts.isTypeAliasDeclaration(node)) pushSymbol(node, 'type', node.name.text, node.name.text, 0);
    else if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      enterFunction(node, qualifier);
      return { inside: qualifier, opened: true };
    }
    return { inside: qualifier, opened: false };
  };

  const visit = (node: ts.Node, qualifier: string): void => {
    importStatement(node);
    const { inside, opened } = declares(node, qualifier);
    carried.enter(node);
    if (ts.isTryStatement(node)) {
      tryStatement(node, inside);
    } else {
      read(node);
      ts.forEachChild(node, (child) => visit(child, inside));
      given(node);
    }
    if (opened) {
      if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) returned(node.body);
      leave();
    }
    carried.leave(node);
  };

  // A default export that answers a route by the file's place is a handler: named as one before the walk enters it
  const answersByPlace: { handler?: string } = {};
  calls.handler(answersByPlace, defaultHandlerOf(sf, path));
  visit(sf, '');
  appendAll(out.objectReconstructions, extractObjectReconstructions(sf, loc));
  appendAll(out.savedOver, typescriptSavedOver(sf, content, loc));
  appendAll(out.packagesNamed, packagesLoadedByValue(sf, path, content));
  if (scopes[0]?.checksIdentity) for (const q of scopes[0].privileged) q.ownershipChecked = true;

  for (const symbol of out.symbols) {
    const back = givenBack.get(symbol.qualifiedName.slice(path.length + 1));
    if (back) symbol.givesBack = distinctValues(back);
  }

  extractNest(sf, path, steps, out);

  calls.finish();
  settleSecrets(out.secrets, path, content);
  appendAll(out.exports, exportsOf(sf, path));
  appendAll(out.sameNames, sameNames(sf, path));
  // Routes a framework names by the file's place: what the module offers one, joined across the project
  const offered = routeModuleOf(sf, path, out, { loc, ...(answersByPlace.handler ? { defaultHandler: answersByPlace.handler } : {}) });
  if (offered) out.routeModules.push(offered);
  const listed = routeConfigOf(sf, path, loc);
  if (listed) out.routeConfigs.push(listed);
  out.envVars = withoutPassedOn(out.envVars, workedOut);
  appendAll(out.envVars, environmentDefinitions(sf, path));
  return out;
}

function hasDefaultValue(node: ts.Node): boolean {
  let p: ts.Node = node;
  while (p.parent && (ts.isParenthesizedExpression(p.parent) || ts.isAsExpression(p.parent) || ts.isNonNullExpression(p.parent))) p = p.parent;
  const parent = p.parent;
  if (parent && ts.isBinaryExpression(parent) && parent.left === p) {
    const k = parent.operatorToken.kind;
    return k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.BarBarToken;
  }
  return false;
}

export { forgetTypeScriptParse } from './ts-parse.js';
