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
import { stableId, SECRET_NAME } from '@recurrsive/core';
import type {
  AccessibilityFact,
  DangerousCallFact,
  EndpointFact,
  EnvVarFact,
  ErrorHandlingFact,
  ExportFact,
  ExportKind,
  FactLocation,
  HttpFramework,
  ImportFact,
  LlmCallFact,
  LlmClientFact,
  LlmProvider,
  OutboundCallFact,
  PerformanceFact,
  Presence,
  SecretFact,
  SymbolFact,
} from '@recurrsive/core';
import { scanSecrets } from './secrets.js';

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
const ROUTER_RECEIVER = /^(app|server|router|api|fastify|instance|r|route|routes|hono|v1|admin|publicRoutes|protectedRoutes|[a-z]+Router|[a-z]+Routes|[a-z]+App)$/i;
const NEXT_ROUTE_FILE = /(^|\/)app\/(.+\/)?route\.[cm]?[jt]sx?$/;
const NEXT_PAGES_API = /(^|\/)pages\/api\/(.+)\.[cm]?[jt]sx?$/;

const SYNC_IO = new Set([
  'readFileSync', 'writeFileSync', 'appendFileSync', 'readdirSync', 'statSync', 'lstatSync', 'existsSync',
  'mkdirSync', 'rmSync', 'unlinkSync', 'copyFileSync', 'renameSync', 'execSync', 'execFileSync', 'spawnSync',
]);

const TOKENISH_NAME = /(token|secret|password|passwd|nonce|salt|otp|apikey|api_key|sessionid|session_id)/i;
const NON_INTERACTIVE = new Set(['div', 'span', 'li', 'p', 'td', 'tr', 'section', 'article', 'img', 'label', 'ul', 'h1', 'h2', 'h3', 'h4']);

interface Scope {
  name: string;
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

function propName(name: ts.PropertyName | ts.BindingName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function objectProps(node: ts.Node | undefined): Map<string, ts.Expression> {
  const out = new Map<string, ts.Expression>();
  if (!node || !ts.isObjectLiteralExpression(node)) return out;
  for (const p of node.properties) {
    if (ts.isPropertyAssignment(p)) {
      const n = propName(p.name);
      if (n) out.set(n, p.initializer);
    } else if (ts.isShorthandPropertyAssignment(p)) {
      out.set(p.name.text, p.name);
    }
  }
  return out;
}

function hasSpread(node: ts.Node | undefined): boolean {
  return !!node && ts.isObjectLiteralExpression(node) && node.properties.some((p) => ts.isSpreadAssignment(p));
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

function rootIdentifier(expr: ts.Expression): string | undefined {
  let e: ts.Expression = expr;
  for (;;) {
    if (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) {
      e = e.expression;
    } else break;
  }
  if (ts.isIdentifier(e)) return e.text;
  if (e.kind === ts.SyntaxKind.ThisKeyword) return 'this';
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

/** The code of an expression with the contents of its string literals blanked: what they say is not code. */
function codeText(e: ts.Expression, sf: ts.SourceFile): string {
  const start = e.getStart(sf);
  const chars = e.getText(sf).split('');
  const blank = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      for (let i = n.getStart(sf) + 1 - start; i < n.end - 1 - start; i++) chars[i] = ' ';
      return;
    }
    ts.forEachChild(n, blank);
  };
  blank(e);
  return chars.join('');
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

const BODY_READ = /\b(req|request|ctx|c|context)\.(body|rawBody)\b|\.req\.(json|parseBody|formData|valid)\s*\(|\b(request|req)\.(json|formData|text)\s*\(|@Body\(/;

function readsBody(handler: ts.Node | undefined, sf: ts.SourceFile): Presence {
  if (!handler) return 'unknown';
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) return BODY_READ.test(handler.getText(sf)) ? 'present' : 'absent';
  return 'unknown';
}

const SQL_RE = /\b(select\s[\s\S]+\sfrom|insert\s+into|update\s+\S+\s+set|delete\s+from|drop\s+table|alter\s+table)\b/i;

const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

/**
 * Cognitive complexity (G. Ann Campbell, SonarSource, 2017): how hard a
 * function is to follow, not how many paths it has. Each break in the flow
 * (if, else, a loop, switch, catch, a ternary, a labelled jump) adds one, and
 * one more for each level it is nested at; a run of the same boolean
 * operator adds one however long it is. A flat list of tests or a long
 * `a || b || c` reads easily and scores low; nested branches score high.
 * Nested functions and classes are measured on their own.
 */
function complexityOf(fn: ts.Node): number {
  let total = 0;
  const visit = (node: ts.Node, nesting: number): void => {
    if (node !== fn && (ts.isFunctionLike(node) || ts.isClassLike(node))) return;
    const nested = (child: ts.Node | undefined, level: number): void => { if (child) visit(child, level); };
    if (ts.isIfStatement(node)) {
      const elseIf = ts.isIfStatement(node.parent) && node.parent.elseStatement === node;
      total += elseIf ? 1 : 1 + nesting;
      nested(node.expression, nesting);
      nested(node.thenStatement, nesting + 1);
      if (node.elseStatement && ts.isIfStatement(node.elseStatement)) nested(node.elseStatement, nesting);
      else if (node.elseStatement) { total += 1; nested(node.elseStatement, nesting + 1); }
      return;
    }
    if (ts.isConditionalExpression(node)) {
      // `a ? x : b ? y : z` reads as else-if: a chained ternary adds one, not a level
      const chained = ts.isConditionalExpression(node.parent) && node.parent.whenFalse === node;
      total += chained ? 1 : 1 + nesting;
      nested(node.condition, nesting);
      nested(node.whenTrue, nesting + 1);
      nested(node.whenFalse, ts.isConditionalExpression(node.whenFalse) ? nesting : nesting + 1);
      return;
    }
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

/** An expression without the wrappers that do not change its value (await, parentheses, `as`, `!`). */
function unwrap(e: ts.Expression): ts.Expression {
  let x = e;
  while (ts.isAwaitExpression(x) || ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x) || ts.isSatisfiesExpression(x)) x = x.expression;
  return x;
}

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

/** Whether an identifier is read as a value: not a type, not a property's or declaration's name. */
function isValueReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if ((ts.isPropertyAccessExpression(parent) && parent.name === id) || (ts.isQualifiedName(parent) && parent.right === id)) return false;
  if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent)
    || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isEnumMember(parent)
    || ts.isGetAccessor(parent) || ts.isSetAccessor(parent) || ts.isJsxAttribute(parent)) && parent.name === id) return false;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isExportSpecifier(parent)) return false;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  for (let n: ts.Node = id; n.parent && !ts.isSourceFile(n); n = n.parent) {
    const p = n.parent;
    // class A extends B: B is read at run time; implements and interface extends are types
    if (ts.isHeritageClause(p)) return p.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(p.parent);
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return false;
    if (ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) return false;
    if (ts.isExpressionStatement(p) || ts.isBlock(p)) return true;
  }
  return true;
}

/**
 * The import declarations a TypeScript compiler drops: every binding they
 * bring in is used only as a type (or not at all), so the module is never
 * loaded at run time. Babel, SWC and esbuild drop the same ones. Plain
 * JavaScript keeps every import.
 */
function erasedImports(sf: ts.SourceFile, path: string): Set<ts.ImportDeclaration> {
  const erased = new Set<ts.ImportDeclaration>();
  if (!/\.[cm]?tsx?$/.test(path)) return erased;
  const bindings = new Map<string, ts.ImportDeclaration>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue;
    const clause = st.importClause;
    if (!clause || clause.isTypeOnly) continue; // a side-effect import is kept; `import type` is already marked
    const names: string[] = [];
    if (clause.name) names.push(clause.name.text);
    const nb = clause.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) names.push(nb.name.text);
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) if (!el.isTypeOnly) names.push(el.name.text);
    if (names.length === 0 && !(nb && ts.isNamedImports(nb) && nb.elements.length > 0)) continue; // `import {} from`: kept
    erased.add(st);
    for (const name of names) bindings.set(name, st);
  }
  if (bindings.size === 0) return erased;
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) {
      // JSX compiles to calls on the factory (React.createElement, h) and keeps its import
      for (const factory of ['React', 'h']) {
        const decl = bindings.get(factory);
        if (decl) erased.delete(decl);
      }
    }
    if (ts.isIdentifier(node)) {
      const decl = bindings.get(node.text);
      if (decl && erased.has(decl) && isValueReference(node)) erased.delete(decl);
    } else if (ts.isShorthandPropertyAssignment(node) || ts.isExportSpecifier(node)) {
      const id = ts.isExportSpecifier(node) ? (node.propertyName ?? node.name) : node.name;
      const decl = ts.isIdentifier(id) ? bindings.get(id.text) : undefined;
      // `export { A }` of an imported binding re-exports it (TypeScript cannot tell here whether A is a type);
      // `export { A } from './x'` names another module's A, not this one's
      const local = !ts.isExportSpecifier(node) || (!node.isTypeOnly && !node.parent.parent.isTypeOnly && !node.parent.parent.moduleSpecifier);
      if (decl && local) erased.delete(decl);
    }
    ts.forEachChild(node, visit);
  };
  for (const st of sf.statements) if (!ts.isImportDeclaration(st)) visit(st);
  return erased;
}

/** The names an import takes from its module, as the module exports them: `default`, each named import's own name, `*` for the whole module. None for an import made for its effect. */
function importedNames(node: ts.ImportDeclaration): string[] {
  const clause = node.importClause;
  if (!clause) return [];
  const names: string[] = [];
  if (clause.name) names.push('default');
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
  if (bindings && ts.isNamedImports(bindings)) for (const el of bindings.elements) names.push((el.propertyName ?? el.name).text);
  return names;
}

/** What an `export … from` passes on: the name it is exported under here → the name it has in the module it comes from (`*` for all of it). */
function reexportedNames(node: ts.ExportDeclaration): Record<string, string> {
  const clause = node.exportClause;
  if (!clause) return { '*': '*' }; // export * from
  if (ts.isNamespaceExport(clause)) return { [clause.name.text]: '*' }; // export * as ns from
  return Object.fromEntries(clause.elements.map((el) => [el.name.text, (el.propertyName ?? el.name).text]));
}

/** What a top-level declaration is, for an export of it. */
function exportKindOf(node: ts.Node): ExportKind {
  if (ts.isFunctionDeclaration(node)) return 'function';
  if (ts.isClassDeclaration(node)) return 'class';
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return 'type';
  if (ts.isVariableDeclaration(node) && node.initializer) {
    let init: ts.Expression = node.initializer;
    while (ts.isParenthesizedExpression(init) || ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression;
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return 'function';
    if (ts.isClassExpression(init)) return 'class';
  }
  return 'value';
}

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  !!(ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === kind));

/**
 * The names a module exports from its own code, and whether its own code
 * uses each of them: an identifier of that name outside the declaration
 * itself and outside the statements that export it. (A name used only inside
 * its own body, as a recursive function's is, is not used.) Use is told by
 * name: another binding of the same name elsewhere in the module counts as
 * one, so what reads this errs towards "used".
 */
function exportsOf(sf: ts.SourceFile, path: string): ExportFact[] {
  interface Local { kind: ExportKind; node: ts.Node }
  const locals = new Map<string, Local>();
  const exported: Array<{ name: string; local?: string; kind?: ExportKind; node: ts.Node }> = [];
  /** Spans whose identifiers do not count as uses: `export { a }`, `export default a`. */
  const exportStatements: ts.Node[] = [];
  const bound = (name: ts.BindingName, onName: (id: ts.Identifier) => void): void => {
    if (ts.isIdentifier(name)) onName(name);
    else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bound(el.name, onName);
  };

  for (const st of sf.statements) {
    const isExport = hasModifier(st, ts.SyntaxKind.ExportKeyword);
    const isDefault = hasModifier(st, ts.SyntaxKind.DefaultKeyword);
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        bound(d.name, (id) => {
          const kind = ts.isIdentifier(d.name) ? exportKindOf(d) : 'value';
          locals.set(id.text, { kind, node: d });
          if (isExport) exported.push({ name: id.text, local: id.text, kind, node: d });
        });
      }
    } else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st) || ts.isModuleDeclaration(st)) {
      const name = st.name && ts.isIdentifier(st.name) ? st.name.text : undefined;
      const kind = exportKindOf(st);
      // The first declaration of a name is the one kept: an overload's signatures come before its body
      if (name && !locals.has(name)) locals.set(name, { kind, node: st });
      if (isExport && (name || isDefault) && !exported.some((e) => e.name === (isDefault ? 'default' : name))) {
        exported.push({ name: isDefault ? 'default' : name!, ...(name ? { local: name } : {}), kind, node: st });
      }
    } else if (ts.isExportAssignment(st)) {
      // export default <expression>; / export = <expression>
      exportStatements.push(st);
      const local = ts.isIdentifier(st.expression) ? st.expression.text : undefined;
      exported.push({ name: 'default', ...(local ? { local } : { kind: 'value' as const }), node: st });
    } else if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
      exportStatements.push(st);
      for (const el of st.exportClause.elements) {
        exported.push({ name: el.name.text, local: (el.propertyName ?? el.name).text, ...(st.isTypeOnly || el.isTypeOnly ? { kind: 'type' as const } : {}), node: el });
      }
    }
  }
  if (exported.length === 0) return [];

  // Where each exported local name is written in the file
  const wanted = new Set(exported.flatMap((e) => (e.local ? [e.local] : [])));
  const written = new Map<string, number[]>();
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && wanted.has(node.text)) written.set(node.text, [...(written.get(node.text) ?? []), node.getStart(sf)]);
    ts.forEachChild(node, walk);
  };
  if (wanted.size > 0) walk(sf);
  const inside = (pos: number, node: ts.Node): boolean => pos >= node.getStart(sf) && pos < node.getEnd();

  return exported.map((e) => {
    const local = e.local ? locals.get(e.local) : undefined;
    // An overloaded function is declared several times under one name: all of them are its declaration
    const declarations = e.local ? sf.statements.filter((st) => (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === e.local) : [];
    const own = [...(local ? [local.node] : []), ...declarations, ...exportStatements];
    const usedLocally = !!e.local && (written.get(e.local) ?? []).some((pos) => !own.some((node) => inside(pos, node)));
    const at = sf.getLineAndCharacterOfPosition((local?.node ?? e.node).getStart(sf));
    return {
      file: path,
      name: e.name,
      kind: e.kind ?? local?.kind ?? 'value',
      loc: { file: path, line: at.line + 1, column: at.character + 1 },
      usedLocally,
    };
  });
}

export function extractTypeScript(path: string, content: string): TsFileFacts {
  const sf = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, scriptKind(path));
  const erased = erasedImports(sf, path);
  const out: TsFileFacts = {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [],
    secrets: [], dangerous: [], errorHandling: [], performance: [], accessibility: [], frameworks: new Set(),
  };

  const loc = (node: ts.Node): FactLocation => {
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const end = sf.getLineAndCharacterOfPosition(node.getEnd());
    return { file: path, line: start.line + 1, column: start.character + 1, endLine: end.line + 1 };
  };
  const snippet = (node: ts.Node): string => node.getText(sf).replace(/\s+/g, ' ').slice(0, 160);

  // Identifier → module specifier, for provider/framework attribution.
  const importedFrom = new Map<string, string>();
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const spec = st.moduleSpecifier.text;
      const clause = st.importClause;
      if (clause?.name) importedFrom.set(clause.name.text, spec);
      const nb = clause?.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) importedFrom.set(nb.name.text, spec);
      if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) importedFrom.set(el.name.text, spec);
    }
  }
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
    const pkg = packageNameOf(spec);
    if (['react', 'next', 'vue', 'svelte', '@angular/core', 'react-native', 'solid-js'].includes(pkg)) out.frameworks.add(pkg);
  }

  // LLM client bindings created in this file: variable/property name → client fact.
  const clientBindings = new Map<string, LlmClientFact>();

  const addImport = (spec: string, node: ts.Node, typeOnly: boolean, dynamic: boolean, names: string[] = ['*'], reexport?: Record<string, string>): void => {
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
      ...(kind === 'package' ? { packageName: packageNameOf(spec) } : {}),
      ...(resolved ? { resolved } : {}),
    });
  };

  const scopes: Scope[] = [{ name: '<module>', tryDepth: 0, loopDepth: 0, async: true, node: undefined, tainted: new Map(), identity: new Map(), answers: new Map(), privileged: [], checksIdentity: false, scopedQuery: false, cleanup: 0 }];
  /** The model calls of this file by id: one learns that its answer is parsed where the parse is found, after the call. */
  const llmCallsById = new Map<string, LlmCallFact>();
  const scope = (): Scope => scopes[scopes.length - 1]!;

  const pushSymbol = (node: ts.Node, kind: SymbolFact['kind'], name: string, qualified: string, params: number): void => {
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
      complexity: kind === 'function' || kind === 'method' ? complexityOf(node) : 0,
      parameterCount: params,
    });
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
    const mtNode = props.get('max_tokens') ?? props.get('max_completion_tokens') ?? props.get('max_output_tokens')
      ?? props.get('maxTokens') ?? props.get('maxOutputTokens');
    const genCfg = objectProps(props.get('generationConfig') ?? props.get('config'));
    const mt2 = mtNode ?? genCfg.get('maxOutputTokens') ?? genCfg.get('max_output_tokens');
    let maxTokens: LlmCallFact['maxTokens'];
    if (mt2 && ts.isNumericLiteral(mt2)) maxTokens = Number(mt2.text);
    else if (mt2) maxTokens = 'dynamic';
    else maxTokens = params && !ts.isObjectLiteralExpression(params) ? 'dynamic' : hasSpread(params) ? 'dynamic' : 'absent';
    const tempNode = props.get('temperature');
    const reqOpts = objectProps(args[1]);
    let timeout: Presence = 'unknown';
    if (reqOpts.has('timeout') || reqOpts.has('signal') || props.has('abortSignal') || props.has('signal')) timeout = 'present';
    const recv = ts.isPropertyAccessExpression(call.expression) ? rootIdentifier(call.expression) : undefined;
    const tail = ts.isPropertyAccessExpression(call.expression) ? chainText(call.expression) : undefined;
    const clientKey = tail?.split('.').slice(0, tail.startsWith('this.') ? 2 : 1).join('.');
    const client = (clientKey && clientBindings.get(clientKey)) || (recv && clientBindings.get(recv));
    if (timeout === 'unknown' && client) timeout = client.timeout;
    const fnText = scope().node?.getText(sf) ?? '';
    const schemaValidated = /\.(safeParse|parse|parseAsync|safeParseAsync)\s*\(/.test(fnText.replace(/JSON\.parse\s*\(/g, ''))
      || /zodResponseFormat|zodTextFormat|generateObject|streamObject|\.chat\.completions\.parse|responses\.parse|output_format|json_schema|ajv|validate\(/.test(fnText);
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
  const readsIdentity = (e: ts.Node): boolean => AUTH_CALL.test(e.getText(sf)) || variablesReadIn(e).some((id) => {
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
    return { targetFromInput: true, ...(URL_GUARD.test(scope().node?.getText(sf) ?? '') ? { targetGuarded: true } : {}) };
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

  const visit = (node: ts.Node, qualifier: string): void => {
    let nextQualifier = qualifier;
    let pushed = false;

    // ── Imports ───────────────────────────────────────────────────────────
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      addImport(node.moduleSpecifier.text, node, !!node.importClause?.isTypeOnly || erased.has(node), false, importedNames(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const passed = reexportedNames(node);
      addImport(node.moduleSpecifier.text, node, node.isTypeOnly, false, [...new Set(Object.values(passed))], passed);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const spec = stringValue(node.moduleReference.expression);
      if (spec) addImport(spec, node, node.isTypeOnly, false);
    }

    // ── Symbols and scopes ────────────────────────────────────────────────
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const name = node.name?.text ?? (ts.isVariableDeclaration(node.parent) ? propName(node.parent.name) : undefined);
      if (name) {
        pushSymbol(node, 'class', name, qualifier ? `${qualifier}.${name}` : name, 0);
        nextQualifier = qualifier ? `${qualifier}.${name}` : name;
      }
    } else if (ts.isInterfaceDeclaration(node)) {
      pushSymbol(node, 'interface', node.name.text, node.name.text, 0);
    } else if (ts.isTypeAliasDeclaration(node)) {
      pushSymbol(node, 'type', node.name.text, node.name.text, 0);
    } else if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      let name: string | undefined;
      let kind: SymbolFact['kind'] = 'function';
      if (ts.isFunctionDeclaration(node)) name = node.name?.text ?? 'default';
      else if (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) {
        name = propName(node.name);
        kind = 'method';
      } else if (ts.isConstructorDeclaration(node)) {
        name = 'constructor';
        kind = 'method';
      } else if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node))) {
        const p = node.parent;
        if (ts.isVariableDeclaration(p)) name = propName(p.name);
        else if (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) {
          name = propName(p.name);
          kind = ts.isPropertyDeclaration(p) ? 'method' : 'function';
        }
      }
      const q = name ? (qualifier ? `${qualifier}.${name}` : name) : `${scope().name}.<anonymous@${loc(node).line}>`;
      if (name) {
        pushSymbol(node, kind, name, q, (node as ts.SignatureDeclaration).parameters.length);
      }
      // A closure reads what its enclosing function holds: request input and the signed-in identity carry in
      scopes.push({ name: q, tryDepth: 0, loopDepth: 0, async: isAsyncFn(node), node, tainted: new Map(scope().tainted), identity: new Map(scope().identity), answers: new Map(scope().answers), privileged: [], checksIdentity: false, scopedQuery: scope().scopedQuery, cleanup: 0 });
      pushed = true;
    }

    // ── Control flow ─────────────────────────────────────────────────────
    if (ts.isTryStatement(node)) {
      scope().tryDepth++;
      visit(node.tryBlock, nextQualifier);
      scope().tryDepth--;
      if (node.catchClause) {
        const block = node.catchClause.block;
        // An empty catch that carries a comment is a documented, deliberate choice.
        const commented = /\/\/|\/\*/.test(block.getText(sf));
        if (block.statements.length === 0 && !commented) {
          out.errorHandling.push({
            kind: 'empty_catch', loc: loc(node.catchClause),
            ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
          });
        }
        const handles = handlesCaughtError(node.catchClause, sf);
        if (handles) scope().cleanup++;
        visit(node.catchClause, nextQualifier);
        if (handles) scope().cleanup--;
      }
      if (node.finallyBlock) {
        scope().cleanup++;
        visit(node.finallyBlock, nextQualifier);
        scope().cleanup--;
      }
      if (pushed) leave();
      return;
    }

    const isLoop = ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node);
    if (isLoop) {
      // for await (…) is intentional sequencing, and while/do loops are
      // usually polling or pagination: only for/for-of/for-in whose
      // iterations are independent are parallelisable, and only over more
      // than a few items (three awaits over a written-out list gain nothing).
      const forAwait = ts.isForOfStatement(node) && !!node.awaitModifier;
      const body = (node as ts.IterationStatement).statement;
      const forLike = ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node);
      const fewItems = ts.isForOfStatement(node) && ts.isArrayLiteralExpression(node.expression) && node.expression.elements.length <= 3
        && !node.expression.elements.some(ts.isSpreadElement);
      if (forLike && !forAwait && !fewItems && containsAwait(body) && iterationsIndependent(node as ts.IterationStatement)) {
        out.performance.push({
          kind: 'await_in_loop', detail: snippet(node).slice(0, 80), loc: loc(node),
          ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
        });
      }
    }

    // ── Calls ─────────────────────────────────────────────────────────────
    if (ts.isCallExpression(node)) {
      // JSON.parse(<what a model answered>): the call that answered has its output parsed, validated or not
      if (isJsonParse(node) && node.arguments[0]) {
        for (const id of answersReadIn(node.arguments[0])) {
          const answered = llmCallsById.get(id);
          if (answered && !answered.schemaValidated) answered.unvalidatedJsonParse = true;
        }
      }
      const callee = node.expression;
      const text = chainText(callee);
      const last = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : undefined;

      // require('x') / import('x')
      if (ts.isIdentifier(callee) && callee.text === 'require' && node.arguments.length === 1) {
        const spec = stringValue(node.arguments[0]);
        if (spec) addImport(spec, node, false, false);
      } else if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        const spec = stringValue(node.arguments[0]);
        if (spec) addImport(spec, node, false, true);
      }

      // Endpoints: app.get('/x', …)
      if (ts.isPropertyAccessExpression(callee) && last && HTTP_METHODS.has(last.toLowerCase())) {
        const route = stringValue(node.arguments[0]);
        const recv = rootIdentifier(callee);
        if (route !== undefined && (route.startsWith('/') || route === '*') && recv && ROUTER_RECEIVER.test(recv) && node.arguments.length >= 2) {
          const opts = node.arguments.length >= 3 ? node.arguments[1] : undefined;
          const optProps = objectProps(opts);
          const middlewareNames = node.arguments.slice(1, -1).map((a) => a.getText(sf)).join(' ');
          const handlerNode = node.arguments[node.arguments.length - 1]!;
          const handlerText = handlerNode.getText(sf);
          out.endpoints.push({
            id: stableId('endpoint', path, last.toUpperCase(), route, node.getStart(sf)),
            method: last.toUpperCase(),
            path: route,
            framework: fw,
            loc: loc(node),
            hasValidation: optProps.has('schema') || /valid|schema|zod/i.test(middlewareNames)
              || ['preHandler', 'preValidation', 'onRequest'].some((k) => /valid|schema|zod/i.test(optProps.get(k)?.getText(sf) ?? ''))
              || /\.(safeParse|parse|parseAsync|validate)\s*\(|\bvalidate[A-Z]\w*\s*\(|assert[A-Z]\w*\s*\(/.test(handlerText),
            readsBody: readsBody(handlerNode, sf),
          });
        }
      }
      // fastify.route({ method, url, schema })
      if (ts.isPropertyAccessExpression(callee) && last === 'route' && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
        const p = objectProps(node.arguments[0]);
        const url = stringValue(p.get('url') ?? p.get('path'));
        const m = p.get('method');
        if (url) {
          const methods = m && ts.isArrayLiteralExpression(m) ? m.elements.map((e) => stringValue(e) ?? '?') : [stringValue(m) ?? 'ALL'];
          for (const method of methods) {
            out.endpoints.push({
              id: stableId('endpoint', path, method.toUpperCase(), url, node.getStart(sf)),
              method: method.toUpperCase(), path: url, framework: fw, loc: loc(node), hasValidation: p.has('schema'),
              readsBody: readsBody(p.get('handler'), sf),
            });
          }
        }
      }

      // Outbound HTTP
      if (ts.isIdentifier(callee) && callee.text === 'fetch' && !isInMemoryUrl(node.arguments[0])) {
        const opts = node.arguments[1];
        let timeout: Presence = 'absent';
        if (opts && !ts.isObjectLiteralExpression(opts)) timeout = 'unknown';
        else if (opts && (objectProps(opts).has('signal') || hasSpread(opts))) timeout = objectProps(opts).has('signal') ? 'present' : 'unknown';
        const target = stringValue(node.arguments[0]) ?? (node.arguments[0] && ts.isTemplateExpression(node.arguments[0]) ? node.arguments[0].head.text : undefined);
        out.outbound.push({
          id: stableId('outbound', path, node.getStart(sf)), api: 'fetch', ...(target ? { target } : {}), timeout,
          handled: scope().tryDepth > 0 || handledByCatch(node), ...targetOrigin(node.arguments[0]), loc: loc(node),
          ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
        });
      } else if (text && /^axios(\.(get|post|put|patch|delete|head|request))?$/.test(text) && importedFrom.get('axios')) {
        const cfg = text === 'axios' ? node.arguments[0] : node.arguments[text.endsWith('get') || text.endsWith('delete') || text.endsWith('head') ? 1 : 2];
        const timeout: Presence = cfg ? (objectProps(cfg).has('timeout') || objectProps(cfg).has('signal') ? 'present' : ts.isObjectLiteralExpression(cfg) ? 'absent' : 'unknown') : 'absent';
        const target = text === 'axios' ? stringValue(objectProps(node.arguments[0]).get('url')) : stringValue(node.arguments[0]);
        out.outbound.push({
          id: stableId('outbound', path, node.getStart(sf)), api: 'axios', ...(target ? { target } : {}), timeout,
          handled: scope().tryDepth > 0 || handledByCatch(node), ...targetOrigin(text === 'axios' ? objectProps(node.arguments[0]).get('url') ?? node.arguments[0] : node.arguments[0]), loc: loc(node),
          ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
        });
      }

      // LLM calls
      if (text) {
        const chain = LLM_CHAINS.find((c) => c.re.test(text));
        if (chain) {
          const recv = rootIdentifier(callee);
          const binding = recv ? clientBindings.get(recv) ?? clientBindings.get(text.split('.').slice(0, 2).join('.')) : undefined;
          const provider = binding?.provider ?? providerForIdentifier(recv, importedFrom)
            ?? (fileProviders.size === 1 ? [...fileProviders][0] : undefined) ?? chain.provider;
          // Only attribute when the file actually uses an LLM SDK or a known client.
          if (provider && (binding || fileProviders.size > 0 || chain.provider === 'anthropic' || chain.provider === 'openai')) {
            // `.completions.create` without a known provider is too ambiguous.
            if (!(chain.api === 'completions.create' && !binding && fileProviders.size === 0)) recordLlmCall(node, provider, chain.api);
          }
        } else if (ts.isIdentifier(callee) && VERCEL_AI_FUNCS.has(callee.text) && importedFrom.get(callee.text) === 'ai') {
          recordLlmCall(node, 'vercel_ai', callee.text);
        } else if (text === 'ollama.chat' || text === 'ollama.generate') {
          if (fileProviders.has('ollama')) recordLlmCall(node, 'ollama', text);
        }
      }

      // Dangerous calls
      if (ts.isIdentifier(callee) && callee.text === 'eval') {
        const a0 = node.arguments[0];
        out.dangerous.push({ kind: 'eval', dynamic: isDynamicString(a0), inputDerived: !!a0 && isInputDerived(a0, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
      }
      if (last && /^(exec|execSync)$/.test(last)) {
        const fromCp = ts.isIdentifier(callee)
          ? /child_process$/.test(importedFrom.get(callee.text) ?? '')
          : /^(cp|childProcess|child_process|child)$/.test(rootIdentifier(callee) ?? '');
        if (fromCp && node.arguments[0]) {
          out.dangerous.push({ kind: 'child_process_exec', dynamic: isDynamicString(node.arguments[0]), inputDerived: isInputDerived(node.arguments[0], sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
        }
      }
      if (last && /^(query|execute|raw|\$queryRawUnsafe|\$executeRawUnsafe|unsafe|exec)$/.test(last) && node.arguments[0]) {
        const a = node.arguments[0];
        if ((ts.isTemplateExpression(a) || (ts.isBinaryExpression(a) && a.operatorToken.kind === ts.SyntaxKind.PlusToken)) && isDynamicString(a) && SQL_RE.test(templateText(a))) {
          out.dangerous.push({ kind: 'sql_interpolation', dynamic: true, inputDerived: isInputDerived(a, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
        }
      }

      // Sync I/O inside async functions
      if (last && SYNC_IO.has(last) && scope().async && scope().name !== '<module>') {
        out.performance.push({
          kind: 'sync_io_in_async', detail: last, loc: loc(node),
          ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
        });
      }

      // Empty .catch(() => {}), except a best-effort cleanup while an error is handled or in finally
      if (last === 'catch' && node.arguments.length === 1 && scope().cleanup === 0) {
        const h = node.arguments[0]!;
        if ((ts.isArrowFunction(h) || ts.isFunctionExpression(h)) && ts.isBlock(h.body) && h.body.statements.length === 0 && !/\/\/|\/\*/.test(h.body.getText(sf))) {
          out.errorHandling.push({
            kind: 'empty_catch', loc: loc(node),
            ...(scope().name !== '<module>' ? { enclosingSymbol: scope().name } : {}),
          });
        }
      }

      // Env vars: Deno.env.get('X')
      if (text === 'Deno.env.get') {
        const name = stringValue(node.arguments[0]);
        if (name) out.envVars.push({ name, hasDefault: hasDefaultValue(node), loc: loc(node) });
      }
    }

    // new X(…) — LLM clients, new Function
    if (ts.isNewExpression(node)) {
      const cls = ts.isIdentifier(node.expression) ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : undefined;
      if (cls === 'Function') {
        const lastArg = node.arguments?.[node.arguments.length - 1];
        out.dangerous.push({ kind: 'new_function', dynamic: isDynamicString(lastArg), inputDerived: !!lastArg && isInputDerived(lastArg, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
      }
      // A known client class imported from a known SDK module.
      const fromModule = cls ? providerForIdentifier(cls, importedFrom) : undefined;
      const mapped = cls ? CLIENT_CLASSES[cls] : undefined;
      const prov: LlmProvider | undefined = fromModule && mapped ? (mapped === 'azure_openai' ? mapped : fromModule) : undefined;
      if (prov) {
        const opts = node.arguments?.[0];
        const props = objectProps(opts);
        const retries = props.get('maxRetries');
        const timeout: Presence = props.has('timeout') || props.has('httpOptions') ? 'present'
          : opts && (!ts.isObjectLiteralExpression(opts) || hasSpread(opts)) ? 'unknown' : 'absent';
        let binding: string | undefined;
        const p = node.parent;
        if (ts.isVariableDeclaration(p)) binding = propName(p.name);
        else if (ts.isPropertyDeclaration(p)) binding = `this.${propName(p.name)}`;
        else if (ts.isBinaryExpression(p) && ts.isPropertyAccessExpression(p.left)) binding = chainText(p.left);
        const fact: LlmClientFact = {
          id: stableId('llm_client', path, node.getStart(sf)), provider: prov, timeout, loc: loc(node),
          ...(binding ? { binding } : {}),
          ...(retries && ts.isNumericLiteral(retries) ? { maxRetries: Number(retries.text) } : {}),
        };
        out.llmClients.push(fact);
        if (binding) clientBindings.set(binding, fact);
      }
    }

    // process.env.X / process.env['X'] / import.meta.env.X
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const objText = chainText(node.expression);
      if (objText === 'process.env' || objText === 'import.meta.env') {
        const name = ts.isPropertyAccessExpression(node) ? node.name.text : stringValue(node.argumentExpression);
        if (name && !(ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)) {
          out.envVars.push({ name, hasDefault: hasDefaultValue(node), loc: loc(node) });
        }
      }
      if (objText === 'process.env' && ts.isPropertyAccessExpression(node) && node.name.text === 'NODE_TLS_REJECT_UNAUTHORIZED'
        && ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && stringValue(node.parent.right) === '0') {
        out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node.parent), loc: loc(node.parent) });
      }
    }

    // x.innerHTML = nonLiteral
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && (node.left.name.text === 'innerHTML' || node.left.name.text === 'outerHTML')) {
      if (isDynamicString(node.right)) {
        out.dangerous.push({ kind: 'inner_html', dynamic: true, inputDerived: isInputDerived(node.right, sf, scope().tainted), snippet: snippet(node), loc: loc(node) });
      }
    }

    // rejectUnauthorized: false
    if (ts.isPropertyAssignment(node) && propName(node.name) === 'rejectUnauthorized' && node.initializer.kind === ts.SyntaxKind.FalseKeyword) {
      out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: snippet(node), loc: loc(node) });
    }

    // const x = req.body.x / const { a } = req.query → x, a are request-derived; so is what is computed
    // from them (const url = schema.url + path), unless it is reduced to a number or a flag
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const init = node.initializer;
      if (!sanitizes(init) && (INPUT_NAME.test(codeText(init, sf)) || readsInput(init))) {
        for (const n of bindingNames(node.name)) scope().tainted.set(n, node.end);
      }
      // const message = res.choices[0].message: what is read from a model's answer is still its answer
      const answered = answersReadIn(init);
      for (const n of bindingNames(node.name)) holdsAnswer(n, node.end, answered);
      // The identity is the auth call's result and what is read straight from it (user, user.id, profile.user_id),
      // never data that merely contains it: rows built with the user's id still name what the request chose
      if (isIdentitySource(init)) {
        for (const n of bindingNames(node.name)) scope().identity.set(n, node.end);
      }
      const created = unwrap(init);
      if (ts.isCallExpression(created) && /^create\w*Client$/.test(chainText(created.expression)?.split('.').pop() ?? '') && PRIVILEGED_KEY.test(created.arguments.map((a) => a.getText(sf)).join(' '))) {
        for (const n of bindingNames(node.name)) privilegedClients.add(n);
      }
    }
    // x = <request input> taints x from here on
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && !sanitizes(node.right) && readsInput(node.right)) {
      scope().tainted.set(node.left.text, node.end);
    }
    // text = res.content, text += chunk.delta: the name holds the answer from here on
    if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.EqualsToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) && ts.isIdentifier(node.left)) {
      holdsAnswer(node.left.text, node.end, answersReadIn(node.right));
    }
    // for (const tool of tools): each item of request input is request input
    if ((ts.isForOfStatement(node) || ts.isForInStatement(node)) && ts.isVariableDeclarationList(node.initializer) && readsInput(node.expression)) {
      for (const d of node.initializer.declarations) for (const n of bindingNames(d.name)) scope().tainted.set(n, d.getStart(sf));
    }
    // for await (const chunk of stream): each piece of an answer is the answer
    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      const answered = answersReadIn(node.expression);
      for (const d of node.initializer.declarations) for (const n of bindingNames(d.name)) holdsAnswer(n, d.getStart(sf), answered);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const receiver = node.expression.expression;
      // list.push(<request input>) makes the list request input
      if ((method === 'push' || method === 'unshift') && ts.isIdentifier(receiver) && node.arguments.some((a) => readsInput(a))) {
        scope().tainted.set(receiver.text, node.end);
      }
      if ((method === 'push' || method === 'unshift') && ts.isIdentifier(receiver)) {
        for (const a of node.arguments) holdsAnswer(receiver.text, node.end, answersReadIn(a));
      }
      // tools.map((tool) => …): the callback's item is request input
      const callback = node.arguments[0];
      if (ITERATORS.has(method) && callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) && readsInput(receiver)) {
        const item = callback.parameters[method === 'reduce' ? 1 : 0];
        if (item) for (const n of bindingNames(item.name)) scope().tainted.set(n, item.getStart(sf));
      }
      // toolCalls.map((call) => …), res.then((message) => …): the callback's item is the answer
      if ((ITERATORS.has(method) || method === 'then') && callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
        const item = callback.parameters[method === 'reduce' ? 1 : 0];
        if (item) for (const n of bindingNames(item.name)) holdsAnswer(n, item.getStart(sf), answersReadIn(receiver));
      }
      // A query through a privileged client, read once at the outermost call of its chain
      const root = rootIdentifier(node.expression);
      const outermost = !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node);
      if (root && outermost && (privilegedClients.has(root) || PRIVILEGED_NAME.test(root)) && /\.(from|rpc|storage)\b|\.auth\.admin\b/.test(chainText(node.expression) ?? node.expression.getText(sf))) {
        const args = chainArguments(node);
        const query: DangerousCallFact = {
          kind: 'privileged_query', dynamic: false, inputDerived: args.some((a) => readsInput(a)),
          signedIn: AUTH_CALL.test(scope().node?.getText(sf) ?? ''), scopedToUser: args.some((a) => readsIdentity(a)),
          // An earlier query tied to the user looked the rows up as theirs; a comparison with the identity is learnt when the function ends
          ...(scope().scopedQuery ? { ownershipChecked: true } : {}),
          snippet: snippet(node), loc: loc(node),
        };
        out.dangerous.push(query);
        scope().privileged.push(query);
        if (query.scopedToUser) scope().scopedQuery = true;
      }
    }
    // row.user_id !== profile.user_id, user.role === 'admin': the function decides by who is signed in
    if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind) && (isIdentitySource(node.left) || isIdentitySource(node.right))) {
      scope().checksIdentity = true;
    }

    // token = Math.random()…
    if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer) {
      const name = propName(node.name);
      if (name && TOKENISH_NAME.test(name) && /Math\.random\s*\(/.test(node.initializer.getText(sf))) {
        out.dangerous.push({ kind: 'insecure_random_token', dynamic: false, inputDerived: false, snippet: snippet(node), loc: loc(node) });
      }
      // const password = "literal"
      const lit = stringValue(node.initializer);
      if (name && lit && SECRET_NAME.test(name) && looksLikeRealSecret(lit)) {
        out.secrets.push({ kind: 'password_assignment', preview: redact(lit), loc: loc(node) });
      }
    }

    // JSX
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map<string, ts.JsxAttribute>();
      let spread = false;
      for (const a of node.attributes.properties) {
        if (ts.isJsxSpreadAttribute(a)) spread = true;
        else if (ts.isJsxAttribute(a)) attrs.set(a.name.getText(sf), a);
      }
      if (attrs.has('dangerouslySetInnerHTML')) {
        const html = attrs.get('dangerouslySetInnerHTML')?.initializer;
        out.dangerous.push({ kind: 'dangerously_set_inner_html', dynamic: true, inputDerived: !!html && INPUT_NAME.test(html.getText(sf)), snippet: snippet(node), loc: loc(node) });
      }
      if (!spread) {
        if (tag === 'img' && !attrs.has('alt')) out.accessibility.push({ kind: 'img_without_alt', element: tag, loc: loc(node) });
        if (tag === 'a' && !attrs.has('href')) out.accessibility.push({ kind: 'anchor_without_href', element: tag, loc: loc(node) });
        if (NON_INTERACTIVE.has(tag) && attrs.has('onClick') && !onlyStopsEvent(attrs.get('onClick')!) && !attrs.has('role') && !attrs.has('onKeyDown') && !attrs.has('onKeyUp') && !attrs.has('onKeyPress')) {
          out.accessibility.push({ kind: 'click_on_non_interactive', element: tag, loc: loc(node) });
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, nextQualifier));
    if (pushed) leave();
  };

  visit(sf, '');
  if (scopes[0]?.checksIdentity) for (const q of scopes[0].privileged) q.ownershipChecked = true;

  // Next.js route handlers and API routes (file-based routing)
  const nextRoute = NEXT_ROUTE_FILE.exec(path);
  if (nextRoute) {
    const appIdx = path.lastIndexOf('app/');
    const routePath = `/${path.slice(appIdx + 4).replace(/\/?route\.[cm]?[jt]sx?$/, '')}`.replace(/\/\([^/]+\)/g, '') || '/';
    for (const s of out.symbols) {
      if (s.exported && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(s.name)) {
        out.endpoints.push({ id: stableId('endpoint', path, s.name, routePath), method: s.name, path: routePath, framework: 'nextjs', loc: s.loc, handler: s.qualifiedName, hasValidation: /\.(safeParse|parse)\(/.test(content), readsBody: BODY_READ.test(content) ? 'present' : 'absent' });
      }
    }
    out.frameworks.add('next');
  }
  const pagesApi = NEXT_PAGES_API.exec(path);
  if (pagesApi && /export\s+default/.test(content)) {
    out.endpoints.push({ id: stableId('endpoint', path, 'ALL'), method: 'ALL', path: `/api/${pagesApi[2]}`.replace(/\/index$/, ''), framework: 'nextjs', loc: { file: path, line: 1, column: 1 }, hasValidation: /\.(safeParse|parse)\(/.test(content), readsBody: BODY_READ.test(content) ? 'present' : 'absent' });
  }
  // NestJS: @Controller('x') + @Get('y')
  if (fw === 'nestjs') extractNest(sf, path, loc, out);

  out.secrets.push(...scanSecrets(path, content));
  out.exports.push(...exportsOf(sf, path));
  return out;
}

/** A name that holds one connection or transaction: its queries run one at a time, in order, whatever the caller does. */
const SHARED_CONNECTION = /^(client|conn|connection|db|tx|trx|transaction|session|em|manager|queryRunner)$/i;
/** A call that runs a callback inside a transaction or on one connection: the callback's parameters are that connection. */
const RUNS_ON_CONNECTION = /(transaction|withTenant|withClient|withConnection|withTx|inTx|serializable)$/i;
/** Methods that change a collection in place: an iteration that calls one on an outer collection depends on the ones before. */
const MUTATING_METHOD = /^(add|set|delete|clear|splice|unshift|shift|pop|sort|reverse|fill)$/;
/** Awaiting one of these in a loop is already batching. */
const BATCHING = /^Promise\.(all|allSettled|any|race)$/;

/** The names of the connection a loop's function was handed, when it runs as the callback of a transaction or a connection. */
function connectionParameters(loop: ts.Node): Set<string> {
  const names = new Set<string>();
  for (let n: ts.Node | undefined = loop.parent; n; n = n.parent) {
    if (!ts.isFunctionLike(n)) continue;
    const call = n.parent;
    if (call && ts.isCallExpression(call) && call.arguments.some((a) => a === n)) {
      const callee = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : '';
      if (RUNS_ON_CONNECTION.test(callee)) for (const p of (n as ts.SignatureDeclaration).parameters) for (const id of bindingNames(p.name)) names.add(id);
    }
    break;
  }
  return names;
}

/**
 * True when no iteration depends on the previous one: the body has no
 * break/return/continue, assigns no variable declared outside the loop and
 * changes no outer collection in place (array `.push` of results is
 * allowed), its awaited calls do not share one connection or transaction
 * (a client, a `tx`, the connection a transaction callback was handed:
 * their queries run in order anyway), and it does not already batch with
 * `Promise.all`.
 */
function iterationsIndependent(loop: ts.IterationStatement): boolean {
  const local = new Set<string>();
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n)) for (const id of bindingNames(n.name)) local.add(id);
    ts.forEachChild(n, collect);
  };
  if ((ts.isForOfStatement(loop) || ts.isForInStatement(loop) || ts.isForStatement(loop)) && loop.initializer) collect(loop.initializer);
  collect(loop.statement);
  let independent = true;
  const check = (n: ts.Node): void => {
    if (!independent || ts.isFunctionLike(n)) return;
    if (ts.isBreakStatement(n) || ts.isContinueStatement(n) || ts.isReturnStatement(n)) {
      independent = false;
      return;
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const root = rootIdentifier(n.left);
      if (!root || !local.has(root)) independent = false;
    }
    if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
      const root = rootIdentifier(n.operand);
      if (!root || !local.has(root)) independent = false;
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && MUTATING_METHOD.test(n.expression.name.text)) {
      const root = rootIdentifier(n.expression.expression);
      if (!root || !local.has(root)) independent = false;
    }
    if (ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)) {
      const call = n.expression;
      if (BATCHING.test(call.expression.getText())) independent = false;
      const receiver = ts.isPropertyAccessExpression(call.expression) ? rootIdentifier(call.expression.expression) : undefined;
      const handed = [receiver, ...call.arguments.map((a) => (ts.isIdentifier(a) ? a.text : undefined))].filter((x): x is string => !!x);
      if (handed.some((name) => SHARED_CONNECTION.test(name) || connections.has(name))) independent = false;
    }
    ts.forEachChild(n, check);
  };
  const connections = connectionParameters(loop);
  check(loop.statement);
  return independent;
}

function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bindingNames(e.name)));
}

function containsAwait(node: ts.Node): boolean {
  let found = false;
  const v = (n: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionLike(n)) return; // awaits inside callbacks run elsewhere
    if (ts.isAwaitExpression(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, v);
  };
  v(node);
  return found;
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

const PLACEHOLDER = /(example|sample|dummy|placeholder|changeme|change-me|your[-_ ]|xxx|\*\*\*|<[^>]+>|\$\{|test|fake|mock|redacted|todo|none|null|undefined|secret|password)/i;

export function looksLikeRealSecret(value: string): boolean {
  if (value.length < 8 || value.length > 200) return false;
  // identifiers such as `customer_api_key` or `api-token-name` are names, not values
  if (/^[a-z0-9]+([_.-][a-z0-9]+)+$/.test(value) || /^[A-Za-z]+$/.test(value)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  if (classes < 2) return false;
  if (PLACEHOLDER.test(value)) return false;
  if (/^[A-Z_]+$/.test(value)) return false; // env var name, not a value
  if (/^https?:\/\//.test(value) && !/:[^/@]+@/.test(value)) return false;
  if (/\s/.test(value)) return false;
  return new Set(value).size >= 6;
}

export function redact(value: string): string {
  return `${value.slice(0, 4)}… (${value.length} chars)`;
}
