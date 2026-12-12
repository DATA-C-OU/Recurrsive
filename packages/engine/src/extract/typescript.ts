/**
 * TypeScript / JavaScript fact extraction on the TypeScript compiler AST.
 *
 * One syntactic pass per file (no type checker, so it is fast and works on
 * any project without its dependencies installed). Facts that need
 * cross-file information (import resolution, LLM client timeouts) are
 * completed by the pipeline afterwards.
 */

import ts from 'typescript';
import { builtinModules } from 'node:module';
import { posix } from 'node:path';
import { isComplexFunction, stableId } from '@recurrsive/core';
import type {
  AccessibilityFact,
  CallFact,
  DangerousCallFact,
  EndpointFact,
  EnvVarFact,
  ErrorHandlingFact,
  ExportFact,
  FactLocation,
  HttpFramework,
  ImportFact,
  LlmCallFact,
  LlmClientFact,
  LlmProvider,
  OutboundCallFact,
  PerformanceFact,
  Presence,
  RequestHookFact,
  SecretFact,
  SymbolFact,
} from '@recurrsive/core';
import { assignsSecret, redact, scanSecrets } from './secrets.js';
import { containsAwait, iterationsIndependent } from './ts-loops.js';
import { erasedImports, exportsOf, importBindings, importedNames, loadBindings, reexportedNames, takenFrom } from './ts-module.js';
import { blockingApi, callsWorthResolving, calleeRef, handedOver, holdersOf, runsOnce } from './ts-calls.js';
import { codeText } from './ts-code-text.js';
import { BODY_READ, checksInput, handsBodyToACheck, registersRoute } from './ts-routes.js';
import { objectProps, onOneBranchOnly, optionPresence, propName, written } from './ts-options.js';
import { environmentDefinitions } from './ts-env.js';
import { bindingNames, isWrittenText, rootIdentifier, unwrap } from './ts-syntax.js';
import { frameworkOfPackage } from './frameworks.js';

export interface TsFileFacts {
  symbols: SymbolFact[];
  imports: ImportFact[];
  exports: ExportFact[];
  endpoints: EndpointFact[];
  outbound: OutboundCallFact[];
  llmClients: LlmClientFact[];
  llmCalls: LlmCallFact[];
  envVars: EnvVarFact[];
  secrets: SecretFact[];
  dangerous: DangerousCallFact[];
  errorHandling: ErrorHandlingFact[];
  performance: PerformanceFact[];
  requestHooks: RequestHookFact[];
  calls: CallFact[];
  accessibility: AccessibilityFact[];
  frameworks: Set<string>;
}

const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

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
const LLM_CHAINS: Array<{ re: RegExp; api: string; provider?: LlmProvider }> = [
  { re: /\.messages\.(create|stream)$/, api: 'messages.create', provider: 'anthropic' },
  { re: /\.beta\.messages\.(create|stream)$/, api: 'messages.create', provider: 'anthropic' },
  { re: /\.chat\.completions\.(create|parse|stream)$/, api: 'chat.completions.create', provider: 'openai' },
  { re: /\.beta\.chat\.completions\.(parse|stream)$/, api: 'chat.completions.parse', provider: 'openai' },
  { re: /\.responses\.(create|parse|stream)$/, api: 'responses.create', provider: 'openai' },
  { re: /(^|\.)completions\.create$/, api: 'completions.create' },
  { re: /\.(generateContent|generateContentStream)$/, api: 'generateContent', provider: 'google' },
  { re: /\.models\.generateContent(Stream)?$/, api: 'models.generateContent', provider: 'google' },
  { re: /\.chat\.(complete|stream)$/, api: 'chat.complete', provider: 'mistral' },
  { re: /\.converse(Stream)?$/, api: 'converse', provider: 'bedrock' },
];

const VERCEL_AI_FUNCS = new Set(['generateText', 'streamText', 'generateObject', 'streamObject']);

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
/** Fastify's hooks that run on every request (the others run at startup, on close or as routes are added). */
const PER_REQUEST_HOOKS = new Set(['onRequest', 'preParsing', 'preValidation', 'preHandler', 'preSerialization', 'onSend', 'onResponse', 'onError', 'onTimeout', 'onRequestAbort']);

const ROUTER_RECEIVER = /^(app|server|router|api|fastify|instance|r|route|routes|hono|v1|admin|publicRoutes|protectedRoutes|[a-z]+Router|[a-z]+Routes|[a-z]+App)$/i;
const NEXT_ROUTE_FILE = /(^|\/)app\/(.+\/)?route\.[cm]?[jt]sx?$/;
const NEXT_PAGES_API = /(^|\/)pages\/api\/(.+)\.[cm]?[jt]sx?$/;

const TOKENISH_NAME = /(token|secret|password|passwd|nonce|salt|otp|apikey|api_key|sessionid|session_id)/i;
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
  /** Names assigned from request input, with where each starts to hold it (its declaration's end). Inherited by closures. */
  tainted: Map<string, number>;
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

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (path.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** Package name from an import specifier (`@a/b/c` → `@a/b`, `x/y` → `x`). */
export function packageNameOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
}

function stringValue(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/** Dotted text of a callee (`a.b.c`), or undefined when not a plain chain. */
function chainText(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (expr.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  if (ts.isPropertyAccessExpression(expr)) {
    const left = chainText(expr.expression);
    return left === undefined ? undefined : `${left}.${expr.name.text}`;
  }
  if (ts.isCallExpression(expr)) {
    const left = chainText(expr.expression);
    return left === undefined ? undefined : `${left}()`;
  }
  if (ts.isNonNullExpression(expr) || ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr)) {
    return chainText(expr.expression);
  }
  return undefined;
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

function templateText(node: ts.Node): string {
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((s) => s.literal.text).join(' ');
  if (ts.isBinaryExpression(node)) return templateText(node.left) + templateText(node.right);
  return stringValue(node) ?? '';
}

/** Accesses that read request/user input. Generic names (params, query) alone are not sources. */
const INPUT_NAME = /\b(req|request)\.(body|query|params|headers|cookies|url|originalUrl|raw)\b|\b(req|request)\.(json|formData|text)\s*\(|\bctx\.(request|query|params)\b|\bc\.req\.|\bevent\.(body|queryStringParameters|pathParameters)\b|\b(searchParams|formData|query)\.get\(|\buserInput\b/;

/**
 * Classify interpolated expressions: request-derived input, or values that
 * are visibly safe (UPPER_CASE constants, literals, numbers, escaping helpers).
 */
function interpolations(node: ts.Node): ts.Expression[] {
  if (ts.isTemplateExpression(node)) return node.templateSpans.map((s) => s.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return [...interpolations(node.left), ...interpolations(node.right)];
  }
  if (isLiteralish(node)) return [];
  return [node as ts.Expression];
}

/** The variables an expression reads: identifiers in the syntax tree, not property names (`x.req`) or string contents. */
function variablesRead(e: ts.Expression): ts.Identifier[] {
  const out: ts.Identifier[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isIdentifier(n)) {
      const parent = n.parent;
      const isPropertyName = parent && ts.isPropertyAccessExpression(parent) && parent.name === n;
      if (!isPropertyName) out.push(n);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(e);
  return out;
}

function isInputDerived(node: ts.Node, sf: ts.SourceFile, tainted: ReadonlyMap<string, number> = new Map()): boolean {
  // `$${params.length + 1}` builds a placeholder index, not a value.
  const placeholderSpans = new Set<ts.Expression>();
  if (ts.isTemplateExpression(node)) {
    let prev = node.head.text;
    for (const span of node.templateSpans) {
      if (/[$?:@]$/.test(prev)) placeholderSpans.add(span.expression);
      prev = span.literal.text;
    }
  }
  return interpolations(node).some((e) => {
    if (placeholderSpans.has(e) || sanitizes(e)) return false; // a number, a flag or a literal carries none of the input
    const text = e.getText(sf);
    if (/^[\w.]+\.length(\s*[-+]\s*\d+)?$/.test(text)) return false;
    if (INPUT_NAME.test(codeText(e, sf))) return true;
    // variables assigned from request input earlier in the same function (not within their own declaration)
    return variablesRead(e).some((id) => {
      const from = tainted.get(id.text);
      return from !== undefined && id.getStart(sf) >= from;
    });
  });
}


function readsBody(handler: ts.Node | undefined, sf: ts.SourceFile): Presence {
  if (!handler) return 'unknown';
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) return BODY_READ.test(codeText(handler, sf)) ? 'present' : 'absent';
  return 'unknown';
}

const SQL_RE = /\b(select\s[\s\S]+\sfrom|insert\s+into|update\s+\S+\s+set|delete\s+from|drop\s+table|alter\s+table)\b/i;

const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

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
    if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) {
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
/** A visible check of a URL's host before it is fetched: an allow-list, a public-address guard, a comparison of its host. */
const URL_GUARD = /(assert|check|ensure|is)(Public|Safe|Allowed|Trusted)(Url|Host|Hostname|Origin|Domain)|allow(ed)?_?(hosts?|origins?|domains?|list)|ssrf|\.(hostname|host|origin)\s*(===|!==|==|!=)|\.(includes|has)\(\s*[\w.]*\.(hostname|host|origin)\b/i;
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
/** Array methods whose callback receives each item. */
const ITERATORS = new Set(['map', 'forEach', 'filter', 'find', 'findLast', 'some', 'every', 'flatMap', 'reduce']);

/** Whether an expression can only be one of the literals written in it (`a ? ' and x = $1' : ''`): the input chose, but none of it gets in. */
function literalOnly(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isConditionalExpression(x)) return literalOnly(x.whenTrue) && literalOnly(x.whenFalse);
  return ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isNumericLiteral(x)
    || x.kind === ts.SyntaxKind.TrueKeyword || x.kind === ts.SyntaxKind.FalseKeyword || x.kind === ts.SyntaxKind.NullKeyword;
}

/** Whether an expression reduces its value to a number, a flag or one of its own literals (Number(x), x.length, a ? 'asc' : 'desc'): nothing of the input's text survives. */
function sanitizes(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (literalOnly(x)) return true;
  if (ts.isCallExpression(x)) return /^(Number|parseInt|parseFloat|Boolean|Math\.\w+)$/.test(x.expression.getText());
  if (ts.isPropertyAccessExpression(x)) return x.name.text === 'length';
  return ts.isPrefixUnaryExpression(x) || ts.isBinaryExpression(x) && /^(===|!==|==|!=|<|>|<=|>=|instanceof|in)$/.test(x.operatorToken.getText());
}

/** Whether a URL is written with its host (`https://api.example.com/${id}`): the request may choose the path, never the server. */
function fixedHost(url: ts.Node): boolean {
  let first: ts.Node = url;
  while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.PlusToken) first = first.left;
  const text = ts.isTemplateExpression(first) ? first.head.text : ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first) ? first.text : undefined;
  return text !== undefined && /^https?:\/\/[^/?#]+[/?#]/i.test(text);
}

/** A call as its readers see it: the callee, its dotted text (`client.messages.create`) and its last name (`create`). */
interface CallSite {
  call: ts.CallExpression;
  callee: ts.Expression;
  text: string | undefined;
  last: string | undefined;
}

/** Whether a string is built at run time (a template with parts, or a concatenation) and reads as SQL. */
function interpolatesSql(a: ts.Expression): boolean {
  return (ts.isTemplateExpression(a) || (ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.PlusToken))
    && isDynamicString(a) && SQL_RE.test(templateText(a));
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
    if (ts.isCallExpression(x)) { args.push(...x.arguments); x = x.expression; }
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

export function extractTypeScript(path: string, content: string): TsFileFacts {
  const sf = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, scriptKind(path));
  const erased = erasedImports(sf, path);
  const out: TsFileFacts = {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [],
    secrets: [], dangerous: [], errorHandling: [], performance: [], requestHooks: [], calls: [], accessibility: [], frameworks: new Set(),
  };

  const loc = (node: ts.Node): FactLocation => {
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const end = sf.getLineAndCharacterOfPosition(node.getEnd());
    return { file: path, line: start.line + 1, column: start.character + 1, endLine: end.line + 1 };
  };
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
    if (specs.has('fastify')) return 'fastify';
    if (specs.has('hono')) return 'hono';
    if (specs.has('express')) return 'express';
    if (specs.has('koa') || specs.has('@koa/router') || specs.has('koa-router')) return 'koa';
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
    } else if (BUILTINS.has(spec) || spec.startsWith('node:') || spec.startsWith('bun:')) {
      kind = 'builtin';
    } else {
      kind = 'package';
    }
    out.imports.push({
      file: path, specifier: spec, kind, typeOnly, dynamic, names, loc: loc(node),
      ...(reexport ? { reexport } : {}),
      ...(bindings && Object.keys(bindings).length > 0 ? { bindings } : {}),
      ...(kind === 'package' ? { packageName: packageNameOf(spec) } : {}),
      ...(resolved ? { resolved } : {}),
    });
  };

  const scopes: Scope[] = [{ name: '<module>', graphNode: '<module>', tryDepth: 0, loopDepth: 0, async: true, node: undefined, tainted: new Map(), identity: new Map(), answers: new Map(), privileged: [], checksIdentity: false, scopedQuery: false, cleanup: 0 }];
  /** The model calls of this file by id: one learns that its answer is parsed where the parse is found, after the call. */
  const llmCallsById = new Map<string, LlmCallFact>();
  const scope = (): Scope => scopes[scopes.length - 1]!;
  /** The code of the function being read. */
  const functionCode = (): string => codeOf(scope().node);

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
    const fnText = codeOf(scope().node, 'literals');
    const schemaValidated = answerChecked(fnText);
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
      readsUsage: /\.usage\b|input_tokens|prompt_tokens|usageMetadata|usage_metadata/.test(fnText),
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
  /** Whether an expression reads request input, directly or through a name that holds it. */
  const readsInput = (e: ts.Node): boolean => isInputDerived(e, sf, scope().tainted);
  /** Where an outbound call's URL comes from: the request, and whether the function checks its host. */
  const targetOrigin = (url: ts.Node | undefined): { targetFromInput?: boolean; targetGuarded?: boolean } => {
    if (!url || !readsInput(url) || fixedHost(url)) return {};
    return { targetFromInput: true, ...(URL_GUARD.test(functionCode()) ? { targetGuarded: true } : {}) };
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
    scope().privileged.push(...done.privileged);
  };

  /** The function a fact stands in, when it stands in one. */
  const enclosing = (): { enclosingSymbol?: string } => (scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {});

  // ── Calls between functions ─────────────────────────────────────────────
  /** Route and hook handlers written in place, by their node: each learns its qualified name when its function is entered. */
  const routeHandlers = new Map<ts.Node, { handler?: string }>();
  /** The function that answers a route or a hook: written in place (named when it is entered), or the name the file calls it by. */
  const routeHandler = (endpoint: { handler?: string }, handler: ts.Node | undefined): void => {
    let h = handler;
    // A handler wrapped by a helper (`asyncHandler(async (req, res) => …)`) is the function the helper is given
    while (h && (ts.isParenthesizedExpression(h) || ts.isAsExpression(h) || ts.isCallExpression(h))) {
      h = ts.isCallExpression(h) ? [...h.arguments].reverse().find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a) || ts.isIdentifier(a)) : h.expression;
    }
    if (!h) return;
    if (ts.isArrowFunction(h) || ts.isFunctionExpression(h)) routeHandlers.set(h, endpoint);
    else if (ts.isIdentifier(h) || ts.isPropertyAccessExpression(h)) {
      const ref = calleeRef(h);
      if (ref) endpoint.handler = ref;
    }
  };
  const callsSeen = new Set<string>();
  /** One edge per caller, callee and kind, where it is first written. Code at a module's top level runs once, at load, and is no caller. */
  const callEdge = (to: string | undefined, kind: CallFact['kind'], node: ts.Node): void => {
    const from = scope().graphNode;
    if (to === undefined || from === '<module>') return;
    const key = `${from}\0${to}\0${kind}`;
    if (callsSeen.has(key)) return;
    callsSeen.add(key);
    out.calls.push({ from, to, kind, loc: loc(node) });
  };
  /** Names that hold what an import made, by the import's binding: a call on one is a call on what the module makes. */
  const holders = new Map<string, Set<string>>();
  const holder = (node: ts.Node): void => {
    const kept = holdersOf(node);
    if (!kept || !(importedFrom.has(kept.from) || loadedFrom.has(kept.from))) return;
    const names = holders.get(kept.from) ?? new Set();
    for (const name of kept.names) names.add(name);
    holders.set(kept.from, names);
  };
  const callEdges = (node: ts.CallExpression | ts.NewExpression): void => {
    callEdge(calleeRef(node.expression), ts.isNewExpression(node) ? 'new' : 'call', node);
    for (const passed of handedOver(node)) callEdge(passed.to, 'reference', passed.node);
  };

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
    return { name: undefined, kind: 'function' };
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
      if (isComplexFunction({ kind: 'function', complexity, lineCount: (l.endLine ?? l.line) - l.line + 1 })) {
        pushSymbol(node, 'function', `${describeAnonymous(node)} at line ${l.line}`, q, node.parameters.length, complexity);
      }
    }
    // The call graph counts a function written in place as part of what encloses it, unless it answers a route
    const route = routeHandlers.get(node);
    if (route) route.handler = `${path}#${q}`;
    const graphNode = name || route ? q : scope().graphNode;
    // A closure reads what its enclosing function holds: request input and the signed-in identity carry in
    scopes.push({ name: q, graphNode, tryDepth: 0, loopDepth: 0, async: isAsyncFn(node), node, tainted: new Map(scope().tainted), identity: new Map(scope().identity), answers: new Map(scope().answers), privileged: [], checksIdentity: false, scopedQuery: scope().scopedQuery, cleanup: 0 });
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

  const catchClause = (clause: ts.CatchClause, qualifier: string): void => {
    // An empty catch that carries a comment is a documented, deliberate choice.
    const commented = /\/\/|\/\*/.test(clause.block.getText(sf));
    if (clause.block.statements.length === 0 && !commented) {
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
   * written-out list gain nothing).
   */
  const awaitInLoop = (node: ts.ForStatement | ts.ForOfStatement | ts.ForInStatement): void => {
    const forAwait = ts.isForOfStatement(node) && !!node.awaitModifier;
    // a list written out in the loop, however it is typed (`[a, b] as const`)
    const listed = ts.isForOfStatement(node) ? unwrap(node.expression) : undefined;
    const fewItems = !!listed && ts.isArrayLiteralExpression(listed) && listed.elements.length <= 3 && !listed.elements.some(ts.isSpreadElement);
    if (forAwait || fewItems || !containsAwait(node.statement) || !iterationsIndependent(node)) return;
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
    if (!stopsEarly) return;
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

  /** Whether a route's options, its middleware or its handler check what the request sends. */
  const routeValidates = (options: Map<string, ts.Expression>, middlewareNames: string, handler: ts.Node): boolean =>
    options.has('schema') || /valid|schema|zod/i.test(middlewareNames)
    || ['preHandler', 'preValidation', 'onRequest'].some((k) => /valid|schema|zod/i.test(codeOf(options.get(k))))
    || checksInput(codeText(handler, sf)) || handsBodyToACheck(handler, sf);

  // Endpoints: app.get('/x', …)
  const routeCall = ({ call, callee, last }: CallSite): void => {
    if (!ts.isPropertyAccessExpression(callee) || !last || !HTTP_METHODS.has(last.toLowerCase())) return;
    const route = stringValue(call.arguments[0]);
    const recv = rootIdentifier(callee);
    if (route === undefined || !(route.startsWith('/') || route === '*') || !recv || !ROUTER_RECEIVER.test(recv) || call.arguments.length < 2) return;
    if (!registersRoute(call)) return;
    const options = objectProps(call.arguments.length >= 3 ? call.arguments[1] : undefined);
    const middlewareNames = call.arguments.slice(1, -1).map((a) => codeText(a, sf)).join(' ');
    const handlerNode = call.arguments[call.arguments.length - 1]!;
    const endpoint: EndpointFact = {
      id: stableId('endpoint', path, last.toUpperCase(), route, call.getStart(sf)),
      method: last.toUpperCase(),
      path: route,
      framework: fw,
      loc: loc(call),
      hasValidation: routeValidates(options, middlewareNames, handlerNode),
      readsBody: readsBody(handlerNode, sf),
    };
    routeHandler(endpoint, handlerNode);
    out.endpoints.push(endpoint);
  };

  // fastify.route({ method, url, schema })
  const routeObject = ({ call, callee, last }: CallSite): void => {
    const options = call.arguments[0];
    if (!ts.isPropertyAccessExpression(callee) || last !== 'route' || !options || !ts.isObjectLiteralExpression(options)) return;
    const p = objectProps(options);
    const url = stringValue(p.get('url') ?? p.get('path'));
    if (!url) return;
    const m = p.get('method');
    const methods = m && ts.isArrayLiteralExpression(m) ? m.elements.map((e) => stringValue(e) ?? '?') : [stringValue(m) ?? 'ALL'];
    for (const method of methods) {
      const endpoint: EndpointFact = {
        id: stableId('endpoint', path, method.toUpperCase(), url, call.getStart(sf)),
        method: method.toUpperCase(), path: url, framework: fw, loc: loc(call), hasValidation: p.has('schema'),
        readsBody: readsBody(p.get('handler'), sf),
      };
      routeHandler(endpoint, p.get('handler'));
      out.endpoints.push(endpoint);
    }
  };

  // Outbound HTTP
  const fetchCall = (call: ts.CallExpression): void => {
    const url = call.arguments[0];
    const opts = call.arguments[1];
    const timeout = optionPresence(opts, ['signal']);
    const target = stringValue(url) ?? (url && ts.isTemplateExpression(url) ? url.head.text : undefined);
    out.outbound.push({
      id: stableId('outbound', path, call.getStart(sf)), api: 'fetch', ...(target ? { target } : {}), timeout,
      handled: scope().tryDepth > 0 || handledByCatch(call), ...targetOrigin(url), loc: loc(call),
      ...enclosing(),
    });
  };

  const axiosCall = (call: ts.CallExpression, text: string): void => {
    const first = call.arguments[0];
    const cfg = text === 'axios' ? first : call.arguments[text.endsWith('get') || text.endsWith('delete') || text.endsWith('head') ? 1 : 2];
    const timeout = optionPresence(cfg, ['timeout', 'signal']);
    const target = text === 'axios' ? stringValue(objectProps(first).get('url')) : stringValue(first);
    out.outbound.push({
      id: stableId('outbound', path, call.getStart(sf)), api: 'axios', ...(target ? { target } : {}), timeout,
      handled: scope().tryDepth > 0 || handledByCatch(call), ...targetOrigin(text === 'axios' ? objectProps(first).get('url') ?? first : first), loc: loc(call),
      ...enclosing(),
    });
  };

  const outboundRequest = ({ call, callee, text }: CallSite): void => {
    if (ts.isIdentifier(callee) && callee.text === 'fetch' && !isInMemoryUrl(call.arguments[0])) fetchCall(call);
    else if (text && /^axios(\.(get|post|put|patch|delete|head|request))?$/.test(text) && importedFrom.get('axios')) axiosCall(call, text);
  };

  // LLM calls
  /** A call that ends like a known SDK's (`.messages.create`), attributed only when the file uses an LLM SDK or a known client. */
  const sdkModelCall = ({ call, callee }: CallSite, text: string, chain: (typeof LLM_CHAINS)[number]): void => {
    const recv = rootIdentifier(callee);
    const binding = recv ? clientBindings.get(recv) ?? clientBindings.get(text.split('.').slice(0, 2).join('.')) : undefined;
    const provider = binding?.provider ?? providerForIdentifier(recv, importedFrom)
      ?? (fileProviders.size === 1 ? [...fileProviders][0] : undefined) ?? chain.provider;
    if (!provider || !(binding || fileProviders.size > 0 || chain.provider === 'anthropic' || chain.provider === 'openai')) return;
    // `.completions.create` without a known provider is too ambiguous.
    if (chain.api === 'completions.create' && !binding && fileProviders.size === 0) return;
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
  /** Whether `exec`/`execSync` is child_process's: imported from it, or called on a name that usually holds it. */
  const fromChildProcess = (callee: ts.Expression): boolean => (ts.isIdentifier(callee)
    ? /child_process$/.test(importedFrom.get(callee.text) ?? '')
    : /^(cp|childProcess|child_process|child)$/.test(rootIdentifier(callee) ?? ''));

  const dangerousCall = ({ call, callee, last }: CallSite): void => {
    const a0 = call.arguments[0];
    if (ts.isIdentifier(callee) && callee.text === 'eval') {
      out.dangerous.push({ kind: 'eval', dynamic: isDynamicString(a0), inputDerived: !!a0 && isInputDerived(a0, sf, scope().tainted), snippet: snippet(call), loc: loc(call) });
    }
    if (last && /^(exec|execSync)$/.test(last) && fromChildProcess(callee) && a0) {
      out.dangerous.push({ kind: 'child_process_exec', dynamic: isDynamicString(a0), inputDerived: isInputDerived(a0, sf, scope().tainted), snippet: snippet(call), loc: loc(call) });
    }
    if (last && /^(query|execute|raw|\$queryRawUnsafe|\$executeRawUnsafe|unsafe|exec)$/.test(last) && a0 && interpolatesSql(a0)) {
      out.dangerous.push({ kind: 'sql_interpolation', dynamic: true, inputDerived: isInputDerived(a0, sf, scope().tainted), snippet: snippet(call), loc: loc(call) });
    }
  };

  // Calls that hold the thread until they are done, in any function (at a module's top level they run once, at load)
  const blockingCall = ({ call }: CallSite): void => {
    if (scope().name === '<module>') return;
    const api = blockingApi(call.expression, (name) => importedFrom.get(name) ?? loadedFrom.get(name));
    if (!api) return;
    out.performance.push({
      kind: 'blocking_call', detail: api, loc: loc(call), ...enclosing(), inAsync: scope().async, runsIn: scope().graphNode,
      ...(runsOnce(call, scope().node) ? { once: true } : {}),
    });
  };

  // What a server runs on requests beside its routes: a not-found or error handler, a per-request hook, middleware
  const requestHook = ({ call, callee, last }: CallSite): void => {
    if (!ts.isPropertyAccessExpression(callee) || !last || fw === 'unknown' || fw === 'nestjs') return;
    const recv = rootIdentifier(callee);
    if (!recv || !ROUTER_RECEIVER.test(recv)) return;
    const first = stringValue(call.arguments[0]);
    let hook: string | undefined;
    if (last === 'setNotFoundHandler' || last === 'setErrorHandler') hook = `${recv}.${last}`;
    else if (last === 'addHook' && first !== undefined && PER_REQUEST_HOOKS.has(first)) hook = `${recv}.addHook('${first}')`;
    else if (last === 'use' && fw !== 'fastify') hook = `${recv}.use`;
    if (!hook) return;
    const fact: RequestHookFact = { hook, loc: loc(call) };
    routeHandler(fact, call.arguments[call.arguments.length - 1]);
    if (fact.handler !== undefined || call.arguments.some((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))) out.requestHooks.push(fact);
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
    routeCall(site);
    routeObject(site);
    outboundRequest(site);
    modelCall(site);
    dangerousCall(site);
    blockingCall(site);
    requestHook(site);
    callEdges(node);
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
      out.dangerous.push({ kind: 'new_function', dynamic: isDynamicString(lastArg), inputDerived: !!lastArg && isInputDerived(lastArg, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
    }
    // A known client class imported from a known SDK module.
    const fromModule = cls ? providerForIdentifier(cls, importedFrom) : undefined;
    const mapped = cls ? CLIENT_CLASSES[cls] : undefined;
    if (fromModule && mapped) llmClient(node, mapped === 'azure_openai' ? mapped : fromModule);
  };

  // ── Environment and unsafe writes ───────────────────────────────────────
  // process.env.X / process.env['X'] / import.meta.env.X
  const environmentRead = (node: ts.PropertyAccessExpression | ts.ElementAccessExpression): void => {
    const objText = chainText(node.expression);
    const assigned = ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    if (objText === 'process.env' || objText === 'import.meta.env') {
      const name = ts.isPropertyAccessExpression(node) ? node.name.text : stringValue(node.argumentExpression);
      if (name) out.envVars.push({ name, hasDefault: assigned ? false : hasDefaultValue(node), loc: loc(node), ...(assigned ? { sets: true as const } : {}) });
    }
    if (objText === 'process.env' && ts.isPropertyAccessExpression(node) && node.name.text === 'NODE_TLS_REJECT_UNAUTHORIZED'
      && ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && stringValue(node.parent.right) === '0') {
      out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node.parent), loc: loc(node.parent) });
    }
  };

  const unsafeWrite = (node: ts.Node): void => {
    // x.innerHTML = nonLiteral
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && (node.left.name.text === 'innerHTML' || node.left.name.text === 'outerHTML')
      && !isWrittenText(node.right)) {
      out.dangerous.push({ kind: 'inner_html', dynamic: true, inputDerived: isInputDerived(node.right, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
    }
    // rejectUnauthorized: false
    if (ts.isPropertyAssignment(node) && propName(node.name) === 'rejectUnauthorized' && node.initializer.kind === ts.SyntaxKind.FalseKeyword) {
      out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node), loc: loc(node) });
    }
  };

  // ── What names hold: request input, a model's answer, the signed-in identity ──
  // const x = req.body.x / const { a } = req.query → x, a are request-derived; so is what is computed
  // from them (const url = schema.url + path), unless it is reduced to a number or a flag
  const declared = (node: ts.VariableDeclaration, init: ts.Expression): void => {
    const names = bindingNames(node.name);
    if (!sanitizes(init) && (INPUT_NAME.test(codeText(init, sf)) || readsInput(init))) {
      for (const n of names) scope().tainted.set(n, node.end);
    }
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
    // x = <request input> taints x from here on
    if (operator === ts.SyntaxKind.EqualsToken && !sanitizes(node.right) && readsInput(node.right)) {
      scope().tainted.set(node.left.text, node.end);
    }
    // text = res.content, text += chunk.delta: the name holds the answer from here on
    if (operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.PlusEqualsToken) {
      holdsAnswer(node.left.text, node.end, answersReadIn(node.right));
    }
  };

  const iterated = (node: ts.ForOfStatement | ts.ForInStatement): void => {
    if (!ts.isVariableDeclarationList(node.initializer)) return;
    // for (const tool of tools): each item of request input is request input
    if (readsInput(node.expression)) {
      for (const d of node.initializer.declarations) for (const n of bindingNames(d.name)) scope().tainted.set(n, d.getStart(sf));
    }
    // for await (const chunk of stream): each piece of an answer is the answer
    if (ts.isForOfStatement(node)) {
      const answered = answersReadIn(node.expression);
      for (const d of node.initializer.declarations) for (const n of bindingNames(d.name)) holdsAnswer(n, d.getStart(sf), answered);
    }
  };

  /** list.push(x): the list holds what x holds, request input or a model's answer. */
  const appended = (node: ts.CallExpression, list: ts.Identifier): void => {
    if (node.arguments.some((a) => readsInput(a))) scope().tainted.set(list.text, node.end);
    for (const a of node.arguments) holdsAnswer(list.text, node.end, answersReadIn(a));
  };

  /** The item a callback is given is what its receiver holds: `tools.map((tool) => …)`, `res.then((message) => …)`. */
  const callbackItem = (method: string, receiver: ts.Expression, callback: ts.ArrowFunction | ts.FunctionExpression): void => {
    const iterates = ITERATORS.has(method);
    if (!iterates && method !== 'then') return;
    const item = callback.parameters[method === 'reduce' ? 1 : 0];
    if (!item) return;
    const names = bindingNames(item.name);
    if (iterates && readsInput(receiver)) for (const n of names) scope().tainted.set(n, item.getStart(sf));
    for (const n of names) holdsAnswer(n, item.getStart(sf), answersReadIn(receiver));
  };

  // A query through a privileged client, read once at the outermost call of its chain
  const privilegedQuery = (node: ts.CallExpression, callee: ts.PropertyAccessExpression): void => {
    const root = rootIdentifier(callee);
    const outermost = !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node);
    if (!root || !outermost || !(privilegedClients.has(root) || PRIVILEGED_NAME.test(root))) return;
    if (!/\.(from|rpc|storage)\b|\.auth\.admin\b/.test(chainText(callee) ?? callee.getText(sf))) return;
    const args = chainArguments(node);
    const query: DangerousCallFact = {
      kind: 'privileged_query', dynamic: false, inputDerived: args.some((a) => readsInput(a)),
      signedIn: AUTH_CALL.test(functionCode()), scopedToUser: args.some((a) => readsIdentity(a)),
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
      // `{{ __html: … }}`: text written in the file (a constant script, a literal) carries no data into the page
      const markup = html && ts.isJsxExpression(html) && html.expression ? objectProps(html.expression).get('__html') : undefined;
      const dynamic = !markup || !isWrittenText(markup);
      out.dangerous.push({ kind: 'dangerously_set_inner_html', dynamic, inputDerived: dynamic && !!html && INPUT_NAME.test(codeText(html, sf)), snippet: snippet(node), loc: loc(node) });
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

  /** What one node says. The order is the order its facts are recorded in. */
  const read = (node: ts.Node): void => {
    if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) awaitInLoop(node);
    if (ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) silentWait(node);
    if (ts.isCallExpression(node)) call(node);
    if (ts.isNewExpression(node)) {
      construction(node);
      callEdges(node);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) environmentRead(node);
    unsafeWrite(node);
    if (ts.isVariableDeclaration(node) && node.initializer) declared(node, node.initializer);
    if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node) || ts.isBinaryExpression(node)) holder(node);
    if (ts.isBinaryExpression(node)) assigned(node);
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) iterated(node);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) methodCall(node, node.expression);
    // row.user_id !== profile.user_id, user.role === 'admin': the function decides by who is signed in
    if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind) && (isIdentitySource(node.left) || isIdentitySource(node.right))) {
      scope().checksIdentity = true;
    }
    if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer) weakSecret(node, node.initializer);
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) jsx(node);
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
    if (ts.isTryStatement(node)) {
      tryStatement(node, inside);
    } else {
      read(node);
      ts.forEachChild(node, (child) => visit(child, inside));
    }
    if (opened) leave();
  };

  visit(sf, '');
  if (scopes[0]?.checksIdentity) for (const q of scopes[0].privileged) q.ownershipChecked = true;

  // Next.js route handlers and API routes (file-based routing): what the file's code does is what each route does
  const fileRoutes = (): void => {
    const appRoute = NEXT_ROUTE_FILE.test(path);
    const pagesApi = NEXT_PAGES_API.exec(path);
    if (!appRoute && !pagesApi) return;
    const code = codeOf(sf);
    const hasValidation = checksInput(code) || handsBodyToACheck(sf, sf);
    const readsBody: Presence = BODY_READ.test(code) ? 'present' : 'absent';
    if (appRoute) {
      const appIdx = path.lastIndexOf('app/');
      const routePath = `/${path.slice(appIdx + 4).replace(/\/?route\.[cm]?[jt]sx?$/, '')}`.replace(/\/\([^/]+\)/g, '') || '/';
      for (const s of out.symbols) {
        if (s.exported && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(s.name)) {
          out.endpoints.push({ id: stableId('endpoint', path, s.name, routePath), method: s.name, path: routePath, framework: 'nextjs', loc: s.loc, handler: s.qualifiedName, hasValidation, readsBody });
        }
      }
      out.frameworks.add('next');
    }
    if (pagesApi && /export\s+default/.test(code)) {
      out.endpoints.push({ id: stableId('endpoint', path, 'ALL'), method: 'ALL', path: `/api/${pagesApi[2]}`.replace(/\/index$/, ''), framework: 'nextjs', loc: { file: path, line: 1, column: 1 }, hasValidation, readsBody });
    }
  };
  fileRoutes();
  // NestJS: @Controller('x') + @Get('y')
  if (fw === 'nestjs') extractNest(sf, path, loc, out);

  for (const imp of out.imports) {
    const held = Object.keys(imp.bindings ?? {}).filter((local) => holders.has(local));
    if (held.length > 0) imp.holders = Object.fromEntries(held.map((local) => [local, [...holders.get(local)!].sort()]));
  }
  out.calls = callsWorthResolving(out.calls, out.symbols, out.imports);
  out.secrets.push(...scanSecrets(path, content));
  out.exports.push(...exportsOf(sf, path));
  out.envVars.push(...environmentDefinitions(sf, path));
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

function extractNest(sf: ts.SourceFile, path: string, loc: (n: ts.Node) => FactLocation, out: TsFileFacts): void {
  const decoratorArg = (d: ts.Decorator): { name: string; arg?: string } | undefined => {
    if (!ts.isCallExpression(d.expression) || !ts.isIdentifier(d.expression.expression)) return undefined;
    return { name: d.expression.expression.text, arg: stringValue(d.expression.arguments[0]) ?? '' };
  };
  for (const st of sf.statements) {
    if (!ts.isClassDeclaration(st)) continue;
    const ctrl = ts.getDecorators(st)?.map(decoratorArg).find((d) => d?.name === 'Controller');
    if (!ctrl) continue;
    for (const m of st.members) {
      if (!ts.isMethodDeclaration(m)) continue;
      for (const d of ts.getDecorators(m) ?? []) {
        const info = decoratorArg(d);
        if (info && /^(Get|Post|Put|Patch|Delete|Head|Options|All)$/.test(info.name)) {
          const route = `/${[ctrl.arg, info.arg].filter(Boolean).join('/')}`.replace(/\/+/g, '/');
          const hasValidation = m.parameters.some((p) => (ts.getDecorators(p) ?? []).some((pd) => /Body|Query|Param/.test(pd.getText(sf)) && /Pipe|Dto/.test(p.getText(sf))));
          const bodyParam = m.parameters.some((p) => (ts.getDecorators(p) ?? []).some((pd) => /^@Body\b/.test(pd.getText(sf))));
          out.endpoints.push({ id: stableId('endpoint', path, info.name.toUpperCase(), route), method: info.name.toUpperCase(), path: route, framework: 'nestjs', loc: loc(m), handler: `${path}#${st.name?.text ?? 'Controller'}.${propName(m.name) ?? ''}`, hasValidation, readsBody: bodyParam ? 'present' : 'absent' });
        }
      }
    }
  }
}

/** The variable a loop's condition bounds by a count (`i < 100`, `tries <= max`), when it does. */
function countedBy(condition: ts.Expression): string | undefined {
  let found: string | undefined;
  const look = (n: ts.Node): void => {
    if (found) return;
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.LessThanToken || n.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken) && ts.isIdentifier(n.left)) {
      found = n.left.text;
      return;
    }
    ts.forEachChild(n, look);
  };
  look(condition);
  return found;
}

/** Up to `count` statements that follow `node` in its block. */
function statementsAfter(node: ts.Statement, count: number): ts.Statement[] {
  const parent = node.parent;
  if (!parent || !(ts.isBlock(parent) || ts.isSourceFile(parent) || ts.isModuleBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent))) return [];
  const statements = parent.statements;
  const i = statements.indexOf(node);
  return i >= 0 ? statements.slice(i + 1, i + 1 + count) : [];
}

/**
 * Whether a statement right after a wait says that it ran out: it throws;
 * returns a status (a literal: `false`, `null`, `'lost'`) or what the loop's
 * condition tested (`return told()` after `while (!told() && …)`), so the
 * caller can tell; or checks (an assertion, a condition that throws or returns).
 */
function saysItRanOut(statement: ts.Statement, tested: string): boolean {
  if (ts.isThrowStatement(statement)) return true;
  if (ts.isReturnStatement(statement)) {
    const value = statement.expression;
    if (!value) return false;
    if (ts.isStringLiteral(value) || ts.isNumericLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) || value.kind === ts.SyntaxKind.FalseKeyword || value.kind === ts.SyntaxKind.NullKeyword) return true;
    return tested.includes(value.getText());
  }
  if (ts.isIfStatement(statement)) return /\b(throw|return)\b/.test(statement.thenStatement.getText());
  if (ts.isExpressionStatement(statement)) return /^(await\s+)?(expect|assert|t\.(fail|ok|true|false)|fail)\b/.test(statement.expression.getText());
  return false;
}

/** Whether a loop's body ends on a condition of its count (`if (attempt === max - 1) throw e`, `… || attempt === max) return result`): running out says so inside. */
function endsOnLastTry(body: ts.Statement, counter: string): boolean {
  const mentions = new RegExp(`\\b${counter}\\b`);
  let found = false;
  const look = (n: ts.Node): void => {
    if (found) return;
    if (ts.isThrowStatement(n) || ts.isReturnStatement(n)) {
      for (let p: ts.Node | undefined = n.parent; p && p !== body.parent; p = p.parent) {
        if ((ts.isIfStatement(p) && mentions.test(p.expression.getText())) || (ts.isConditionalExpression(p) && mentions.test(p.condition.getText()))) {
          found = true;
          return;
        }
      }
    }
    ts.forEachChild(n, look);
  };
  look(body);
  return found;
}
