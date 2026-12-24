/**
 * Where a Go file reads the request it answers: from the standard library's
 * own request, or from what a framework hands a handler in its place. Go
 * writes types down, so a request is known by its type and not by its name.
 */

import type { CarriedValue } from '@recurrsive/core';
import type { GoScopes } from './go-scopes.js';
import { argumentsOf, calleeOf, itemType, lastName, operandOf, stringValue, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** What someone sent, as it was sent. */
export const SENT: readonly CarriedValue[] = [{ leads: true, itself: true }];
/** The request as a whole: a function it is handed to may give back any of what was sent. */
const WHOLE: readonly CarriedValue[] = [{ leads: true, itself: true, request: true }];

const REQUEST = 'net/http.Request';
/** What a framework hands its handlers to read the request with. */
const CONTEXT = /^github\.com\/(gin-gonic\/gin|labstack\/echo|gofiber\/fiber)\.(Context|Ctx)$/;
/** Of a request, its own address: the server's, whatever the request asked for. What is asked after its `?` is the sender's. */
const OWN_ADDRESS: ReadonlySet<string> = new Set(['URL', 'RequestURI', 'OriginalURL', 'Path']);
const ADDRESSED: readonly CarriedValue[] = [{ itself: true }];
/** What of the standard library's request is data someone sent; its method and its context are not among them. */
const OF_REQUEST: ReadonlySet<string> = new Set([
  'URL', 'RequestURI', 'Form', 'PostForm', 'MultipartForm', 'Header', 'Body', 'Trailer',
  'FormValue', 'PostFormValue', 'PathValue', 'FormFile', 'Cookie', 'Cookies', 'CookiesNamed', 'Referer', 'UserAgent', 'BasicAuth', 'MultipartReader',
]);
/** The same of the frameworks' contexts: Gin's, Echo's and Fiber's. */
const OF_CONTEXT: ReadonlySet<string> = new Set([
  'Param', 'Params', 'ParamNames', 'ParamValues', 'AllParams', 'Query', 'DefaultQuery', 'GetQuery', 'QueryArray', 'GetQueryArray', 'QueryMap', 'GetQueryMap', 'QueryParam', 'QueryParams', 'QueryString', 'Queries',
  'PostForm', 'DefaultPostForm', 'GetPostForm', 'PostFormArray', 'GetPostFormArray', 'PostFormMap', 'FormValue', 'FormParams', 'FormFile', 'MultipartForm',
  'GetHeader', 'GetReqHeaders', 'Cookie', 'Cookies', 'GetRawData', 'Body', 'BodyRaw', 'OriginalURL', 'Path',
]);
/** What gives the standard library's request, of a framework's context: `c.Request`, `c.Request()`. */
const GIVES_REQUEST = /^github\.com\/(gin-gonic\/gin|labstack\/echo)\.Context\.Request$/;
/** Functions of routers that read the part of the address a pattern names, by the request they are handed. */
const READS_ADDRESS = /^github\.com\/(go-chi\/chi\.(URLParam|URLParamFromCtx)|gorilla\/mux\.Vars|julienschmidt\/httprouter\.ParamsFromContext)$/;
/** What HttpRouter hands a handler beside the request: the parts of the address. */
const ADDRESS_PARTS = 'github.com/julienschmidt/httprouter.Params';

/** Methods and functions that write what they read into what they are handed the address of: `Decode(&order)`, `c.ShouldBindJSON(&order)`, `json.Unmarshal(body, &order)`. */
const FILLS = /^(Decode|DecodeJSON|DecodeXML|DecodeForm|DecodeElement|Unmarshal(JSON|XML|YAML|Text)?|(Should|Must)?Bind(JSON|XML|YAML|TOML|Query|QueryParams|PathParams|Header|Headers|Uri|URI|Body|BodyWith(JSON|XML)?|With)?|(Body|Query|Params|ReqHeader|Cookie)Parser)$/;

/** What a call writes into one of its arguments. */
interface Filled { target: SyntaxNode; from: SyntaxNode | 'the request' }

const sentAs = (name: string): readonly CarriedValue[] => (OWN_ADDRESS.has(name) ? ADDRESSED : SENT);

export class GoInput {
  constructor(private readonly scopes: GoScopes) {}

  /** Whether an expression is the request, or what a framework hands a handler in its place. */
  isRequest(e: SyntaxNode): boolean {
    const type = this.scopes.typeOf(e);
    return type !== undefined && (type === REQUEST || CONTEXT.test(type) || GIVES_REQUEST.test(type));
  }

  /**
   * What an expression reads of the request: a part of it (`r.URL`,
   * `c.Query("sort")`), or the whole of it, for one handed on; undefined
   * when it is neither.
   */
  read(x: SyntaxNode): readonly CarriedValue[] | undefined {
    const callee = x.type === 'call_expression' ? calleeOf(x) : x;
    if (callee !== x && READS_ADDRESS.test(this.scopes.packageFunction(callee) ?? '')) return SENT;
    if (callee.type === 'selector_expression') {
      const operand = operandOf(callee)!;
      const name = lastName(callee) ?? '';
      const type = this.scopes.packageOf(operand) === undefined ? this.scopes.typeOf(operand) : undefined;
      if (type !== undefined) {
        if (type === REQUEST || GIVES_REQUEST.test(type)) return OF_REQUEST.has(name) ? sentAs(name) : undefined;
        if (CONTEXT.test(type) && callee !== x) return OF_CONTEXT.has(name) || (name === 'Get' && /fiber/.test(type)) ? sentAs(name) : undefined;
      }
    }
    if (x.type !== 'identifier' && x.type !== 'selector_expression' && x.type !== 'call_expression') return undefined;
    const type = this.scopes.typeOf(x);
    if (type === ADDRESS_PARTS) return SENT;
    return type !== undefined && (type === REQUEST || CONTEXT.test(type) || GIVES_REQUEST.test(type)) ? WHOLE : undefined;
  }

  /** What a call writes into what it is handed the address of, when it is one that reads into it. */
  filledBy(call: SyntaxNode): Filled | undefined {
    const callee = calleeOf(call);
    const name = lastName(callee) ?? '';
    if (!FILLS.test(name)) return undefined;
    const args = argumentsOf(call);
    const operand = operandOf(callee);
    const isPackages = operand !== undefined && this.scopes.packageOf(operand) !== undefined;
    // The last argument is written into, but for Bind's own ways that name how after it (`c.ShouldBindWith(&order, binding.Form)`)
    const target = /With$/.test(name) ? args[0] : args.filter(isAddress).at(-1) ?? args.at(-1);
    if (!target || !operand) return undefined;
    if (isPackages) return args.length > 1 ? { target, from: args.find((a) => a !== target)! } : undefined;
    if (this.isRequest(operand)) return { target, from: 'the request' };
    // `json.NewDecoder(r.Body).Decode(&order)`: read from what the decoder was made of; `decoder.Decode(&order, r.Form)`: from what it is handed
    return { target, from: args.find((a) => a !== target) ?? operand };
  }
}

/** Whether an argument is the address of something: `&order`. */
export const isAddress = (e: SyntaxNode): boolean => { const x = unwrapped(e); return x.type === 'unary_expression' && x.childForFieldName('operator')?.type === '&'; };

const NUMBERS = /^(u?int(8|16|32|64)?|uintptr|float(32|64)|complex(64|128)|byte|rune)$/;
/** Types of the standard library that hold a text or bytes someone may have chosen; every other of its types holds none. */
const HOLDS_TEXT = /^(net\/url\.(URL|Values|Userinfo)|net\/http\.(Header|Cookie|Request)|encoding\/json\.(RawMessage|Number|Decoder)|io\.\w*Reader\w*|io\.ReadCloser|bufio\.(Reader|Scanner)|bytes\.(Buffer|Reader)|strings\.(Builder|Reader)|text\/template\.\w+|html\/template\.\w+|mime\/multipart\.\w+|database\/sql\.NullString|net\/textproto\.MIMEHeader)$/;

/** Whether nothing of a type is a text someone chose: a number, a flag, an error, a moment, a connection. */
export function isPlainType(type: string | undefined): boolean {
  if (type === undefined) return false;
  if (NUMBERS.test(type) || type === 'bool' || type === 'error') return true;
  if (/^(github\.com\/(google|gofrs|satori)\/(go\.)?uuid\.(Null)?UUID|github\.com\/oklog\/ulid\.ULID|github\.com\/shopspring\/decimal\.Decimal)$/.test(type)) return true;
  // The standard library's paths have no dot before their first slash
  const at = type.lastIndexOf('.');
  if (at < 0) return false;
  const path = type.slice(0, at);
  return !/^[^/]*\./.test(path) && /^[a-z]/.test(type.slice(at + 1)) === false && STANDARD_WITH_TYPES.has(path) && !HOLDS_TEXT.test(type);
}

/** The packages of the standard library whose types functions are handed. */
const STANDARD_WITH_TYPES: ReadonlySet<string> = new Set(['time', 'context', 'sync', 'sync/atomic', 'net', 'net/http', 'net/netip', 'database/sql', 'log', 'log/slog', 'math/big', 'regexp', 'os', 'os/exec', 'crypto/tls', 'crypto/x509', 'reflect', 'hash', 'testing']);

/** Whether a parameter carries nothing someone chose: by its type, with the list or the map it is of looked into. */
export function isPlainParameter(type: SyntaxNode, scopes: GoScopes): boolean {
  let t: SyntaxNode | null | undefined = type;
  while (t && /^(pointer_type|parenthesized_type)$/.test(t.type)) t = t.namedChildren[0];
  if (!t) return false;
  if (t.type === 'function_type' || t.type === 'channel_type') return true;
  // `[]byte` is a text, whatever `byte` is
  if (t.type === 'slice_type' || t.type === 'array_type') { const of = itemType(t); return of !== null && of.text !== 'byte' && of.text !== 'uint8' && isPlainParameter(of, scopes); }
  if (t.type === 'map_type') return false;
  return isPlainType(t.type === 'type_identifier' && !scopes.top.has(t.text) ? t.text : scopes.fullType(t.text));
}

/** What a text written out, or an index, names of what it is asked of. */
export const keyOf = (key: SyntaxNode | null | undefined): string | undefined => { const x = key ? unwrapped(key) : undefined; return stringValue(x) ?? (x?.type === 'int_literal' ? x.text : undefined); };
