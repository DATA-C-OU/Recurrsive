/**
 * What the program is handed that whoever asks wrote, without a request in
 * sight: the parts of its address a framework gives a page, a loader or a
 * route's handler; every argument of a server action, which is an endpoint
 * whose address the browser is given; what a tRPC procedure was sent; what
 * a router's hook reads of the address; and the browser's own address,
 * which is the link that was followed. And the parameters NestJS, tsoa and
 * their like fill from the request, as a decorator of each says.
 */

import ts from 'typescript';
import { addUnder } from '@recurrsive/core';
import { chainText, declarationOf, hasModifier, isCallback, moduleOf, unwrap } from './ts-syntax.js';

/** What a framework hands a function: in which files, exported under which names, as which parameter, and at which paths of it stands what the caller wrote ('' for all of it). */
interface Handing { file: RegExp; exports: RegExp; at: number; holds: readonly string[] }

const VERBS = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|ALL|fallback)$/;
const HANDINGS: readonly Handing[] = [
  // Next.js: the app directory's pages, images and handlers, then the pages directory's
  { file: /(^|\/)app\/(.*\/)?(page|layout|default)\.[jt]sx?$/, exports: /^(default|generateMetadata|generateViewport)$/, at: 0, holds: ['params', 'searchParams'] },
  { file: /(^|\/)app\/(.*\/)?(opengraph-image|twitter-image|icon|apple-icon)\.[jt]sx?$/, exports: /^default$/, at: 0, holds: ['params'] },
  { file: /(^|\/)app\/(.*\/)?route\.[jt]sx?$/, exports: VERBS, at: 1, holds: ['params'] },
  { file: /(^|\/)pages\/.*\.[jt]sx?$/, exports: /^(getServerSideProps|getStaticProps)$/, at: 0, holds: ['params', 'query'] },
  // SvelteKit
  { file: /(^|\/)\+(page|layout)(\.server)?\.[jt]s$/, exports: /^load$/, at: 0, holds: ['params'] },
  { file: /(^|\/)\+server\.[jt]s$/, exports: VERBS, at: 0, holds: ['params'] },
  // Remix and React Router: their modules are wherever the routes say, so their functions are known by name
  { file: /\.[jt]sx?$/, exports: /^(loader|action|clientLoader|clientAction)$/, at: 0, holds: ['params'] },
  // Astro's endpoints
  { file: /(^|\/)src\/pages\/.*\.[jt]s$/, exports: VERBS, at: 0, holds: ['params'] },
];

/** The names a file's top level is exported under, by the name it has there. */
const exportedAs = new WeakMap<ts.SourceFile, Map<string, string[]>>();
function exportsOf(sf: ts.SourceFile): Map<string, string[]> {
  let known = exportedAs.get(sf);
  if (known) return known;
  exportedAs.set(sf, known = new Map());
  const names = known;
  const add = (local: string, name: string): void => addUnder(names, local, name);
  for (const s of sf.statements) {
    if (ts.isExportAssignment(s) && !s.isExportEquals) {
      // `export default withAuth(Page)` exports what it wraps
      for (let at: ts.Expression | undefined = unwrap(s.expression); at; at = ts.isCallExpression(at) && at.arguments[0] ? unwrap(at.arguments[0]) : undefined) if (ts.isIdentifier(at)) add(at.text, 'default');
    } else if (ts.isExportDeclaration(s) && !s.moduleSpecifier && s.exportClause && ts.isNamedExports(s.exportClause)) {
      for (const e of s.exportClause.elements) add((e.propertyName ?? e.name).text, e.name.text);
    }
  }
  return known;
}

/** The names a function is exported under: its own, or those of what it is written into (`export const GET = withAuth(async (req, { params }) => …)`). */
function exportNamesOf(fn: ts.SignatureDeclaration): string[] {
  if (ts.isFunctionDeclaration(fn)) {
    const exported = hasModifier(fn, ts.SyntaxKind.ExportKeyword) ? [hasModifier(fn, ts.SyntaxKind.DefaultKeyword) ? 'default' : fn.name?.text ?? ''] : [];
    return [...exported, ...(fn.name ? exportsOf(fn.getSourceFile()).get(fn.name.text) ?? [] : [])];
  }
  if (!isCallback(fn)) return [];
  let at: ts.Node = fn;
  while (ts.isCallExpression(at.parent) && at.parent.expression !== at || ts.isParenthesizedExpression(at.parent) || ts.isAsExpression(at.parent) || ts.isSatisfiesExpression(at.parent)) at = at.parent;
  const holder = at.parent;
  if (ts.isExportAssignment(holder)) return ['default'];
  if (!ts.isVariableDeclaration(holder) || !ts.isIdentifier(holder.name) || !ts.isVariableStatement(holder.parent.parent) || !ts.isSourceFile(holder.parent.parent.parent)) return [];
  return [...(hasModifier(holder.parent.parent, ts.SyntaxKind.ExportKeyword) ? [holder.name.text] : []), ...(exportsOf(fn.getSourceFile()).get(holder.name.text) ?? [])];
}

/** Whether code starts by saying that it runs on the server for whoever calls it. */
const saysServer = (statements: readonly ts.Statement[] | undefined): boolean => {
  for (const s of statements ?? []) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return false;
    if (s.expression.text === 'use server') return true;
  }
  return false;
};

/** A server action: a function that says so itself, or one a module that says so exports. */
function isServerAction(fn: ts.SignatureDeclaration): boolean {
  const body = 'body' in fn && fn.body && ts.isBlock(fn.body as ts.Node) ? fn.body as ts.Block : undefined;
  return saysServer(body?.statements) || (saysServer(fn.getSourceFile().statements) && exportNamesOf(fn).length > 0);
}

/** A tRPC procedure's own function: what `.query`, `.mutation` or `.subscription` of a chain that names its input is given. */
function isProcedure(fn: ts.Node): boolean {
  const call = fn.parent;
  return ts.isCallExpression(call) && call.arguments[0] === fn && ts.isPropertyAccessExpression(call.expression)
    && /^(query|mutation|subscription)$/.test(call.expression.name.text) && /(^|[.)])input\(\)/.test(chainText(call.expression.expression) ?? '');
}

/** Packages whose decorators fill a parameter from the request, and the ones that do. */
const FILLS = /^(@nestjs\/(common|graphql|microservices|websockets)|tsoa|@tsoa\/runtime|routing-controllers|@loopback\/rest)$/;
const FILLED = /^(Param|Params|Query|Queries|QueryParam|QueryParams|Body|BodyParam|BodyProp|Path|Headers?|HeaderParam|HeaderParams|Cookies|CookieParam|Args|Payload|MessageBody|FormField|UploadedFiles?)$/;
/** Pipes that let through what is no text somebody chose. */
const LETS_NO_TEXT = /^Parse(Int|Float|Bool|Enum|UUID|Date)Pipe$/;

/** Whether a decorator fills a parameter from the request, with nothing that lets only a number or a name of a list through. */
function isFilled(parameter: ts.ParameterDeclaration): boolean {
  return (ts.getDecorators(parameter) ?? []).some(({ expression }) => {
    if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression) || !FILLED.test(expression.expression.text)) return false;
    const binding = declarationOf(expression.expression);
    return binding !== undefined && FILLS.test(moduleOf(binding) ?? '')
      && !expression.arguments.some((a) => LETS_NO_TEXT.test((ts.isNewExpression(a) ? a.expression : a).getText()));
  });
}

/**
 * What a parameter is handed that the caller wrote: the paths of it at which
 * that stands ('' for all of it), and whether the framework holds it to its
 * type. Nothing checks a type as a program runs, so a page that expects a
 * number is handed any text; NestJS and tsoa read the types and do.
 */
export interface Handed { holds: readonly string[]; typed: boolean }

/** Asked once for each parameter: a variable of it is read wherever it is used. */
const handings = new WeakMap<ts.ParameterDeclaration, Handed | null>();
export function handedTo(parameter: ts.ParameterDeclaration): Handed | null {
  let known = handings.get(parameter);
  if (known === undefined) handings.set(parameter, known = readHanded(parameter));
  return known;
}

function readHanded(parameter: ts.ParameterDeclaration): Handed | null {
  const fn = parameter.parent;
  const at = fn.parameters.indexOf(parameter);
  if (isFilled(parameter)) return { holds: [''], typed: true };
  if (at === 0 && isProcedure(fn)) return { holds: ['input', 'rawInput'], typed: false };
  if (isServerAction(fn)) return { holds: [''], typed: false };
  const names = exportNamesOf(fn);
  const { fileName } = fn.getSourceFile();
  const holds = HANDINGS.filter((h) => h.at === at && h.file.test(fileName) && names.some((n) => h.exports.test(n))).flatMap((h) => h.holds);
  return holds.length > 0 ? { holds, typed: false } : null;
}

/** Packages whose hooks read the address a page is at. */
const ROUTERS = /^(next\/(navigation|router|compat\/router)|react-router(-dom)?|@remix-run\/react|@tanstack\/react-router|wouter|vue-router|expo-router|#imports|#app|nuxt\/app)$/;
/** What a router's hooks give, and at which paths of it stands what the address says. */
const HOOKS: Readonly<Record<string, readonly string[]>> = {
  useSearchParams: [''], useParams: [''], useLocalSearchParams: [''], useGlobalSearchParams: [''], useSearch: [''],
  useRouter: ['query', 'asPath'], useRoute: ['query', 'params', 'hash', 'fullPath'], useLocation: ['search', 'hash', 'pathname', 'searchStr'],
};
/** The browser's address, and the page a link was followed from. */
const BROWSER_ADDRESS = /^(window\.|document\.|globalThis\.|self\.)?location\.(search|hash|href|pathname)$|^(window\.)?document\.(URL|documentURI|referrer)$/;

/** What a page of Astro (`Astro.params`) or SvelteKit (`page.params`, `$page.url.hash`) knows of its own address. */
const OWN_PAGE = /^(Astro\.params|\$?page\.(params|url\.(search|hash|href|pathname)))$/;

/** Words a file has that reads any of these: asked before any of its expressions is. */
export const NAMES_ADDRESS = /\b(use(Local|Global)?SearchParams|useParams|useSearch|useRouter|useRoute|useLocation|location|documentURI|document\.URL|referrer|Astro|page)\b/;

/** The paths at which an expression holds what the address says: a router's hook where it is called, or the browser's own; none for anything else. */
export function addressAt(x: ts.Expression): readonly string[] {
  if (ts.isCallExpression(x)) {
    const callee = unwrap(x.expression);
    if (!ts.isIdentifier(callee) || !(callee.text in HOOKS)) return [];
    const binding = declarationOf(callee);
    // Nuxt puts them within reach without an import
    return binding === undefined || ROUTERS.test(moduleOf(binding) ?? '') ? HOOKS[callee.text]! : [];
  }
  if (!ts.isPropertyAccessExpression(x)) return [];
  const chain = chainText(x) ?? '';
  const own = OWN_PAGE.test(chain);
  if (!own && !BROWSER_ADDRESS.test(chain)) return [];
  let root: ts.Expression = x;
  while (ts.isPropertyAccessExpression(root)) root = root.expression;
  if (!ts.isIdentifier(root)) return [];
  const binding = declarationOf(root);
  // `page` is what `$app/state` gives; `$page` and `Astro` no code declares
  return (root.text === 'page' ? binding !== undefined && /^\$app\/(state|stores)$/.test(moduleOf(binding) ?? '') : binding === undefined) ? [''] : [];
}
