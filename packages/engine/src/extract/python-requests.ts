/** Where a Python file reads the request it answers, in the words of the frameworks that hand it over. */

import type { CarriedValue } from '@recurrsive/core';
import type { PythonScopes } from './python-scopes.js';
import { unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { classIn, ownName, parametersOf } from './python-types.js';

/** What of a request is data someone sent, as Flask, Django and its REST framework, Starlette, aiohttp, Sanic, Bottle, Pyramid, Falcon and Tornado name it. */
const REQUEST_DATA = new Set([
  'args', 'form', 'forms', 'values', 'json', 'data', 'files', 'body', 'stream', 'query', 'params', 'headers', 'cookies', 'media', 'arguments', 'matchdict', 'match_info',
  'query_params', 'query_string', 'path_params', 'view_args', 'path', 'full_path', 'path_info', 'raw_path', 'rel_url', 'GET', 'POST', 'FILES', 'COOKIES', 'META',
  'get_json', 'get_data', 'get_full_path', 'get_param', 'get_param_as_list', 'get_media', 'get_header', 'post', 'text', 'read',
]);
/** Of a request, its own address: the server's, whatever the request asked for. */
const OWN_ADDRESS = new Set(['url', 'base_url', 'host_url', 'url_root', 'build_absolute_uri', 'host', 'get_host']);
/** What the standard library's HTTP server gives its handler of the request, on the handler itself. */
const HANDLER_HOLDS = new Set(['path', 'headers', 'rfile', 'requestline']);
/** Tornado's handlers are asked for the request's data themselves. */
const HANDLER_READS = /^get_(query_|body_)?arguments?$|^get_cookie$|^get_json_body$/;
/** The class a request is of, in the frameworks that hand it over. Any other class of that ending is a project's own (`request: CreateOrderRequest`). */
const REQUEST_CLASS = /(^|\.)(Http|WSGI|ASGI|Wsgi|Asgi|Web|Drf)?Request$/;

/** Packages that hand a request over. A `Request` a file imports from anywhere else is a class of the project's: a message between its processes, a call it makes. */
const FRAMEWORK = /^(flask|django|rest_framework|starlette|fastapi|aiohttp|sanic|bottle|pyramid|falcon|tornado|werkzeug|webob|litestar|starlite|quart|ninja|blacksheep|robyn|connexion|responder|cherrypy|webapp2|twisted|channels|chalice|microdot|emmett|masonite|uvicorn|oauthlib|strawberry)\b/;

/** The request as a whole, or a part of it as it was sent. */
export const SENT: readonly CarriedValue[] = [{ leads: true, itself: true }];

export class PythonRequests {
  /** The functions that read the request a framework keeps under a name of its own (Flask's `request`): only a request runs them. */
  readonly onRequests = new Set<SyntaxNode>();
  /** The functions whose code reads a request in a way only a framework's handler can: those, Tornado's (`self.get_argument('q')`), and one that calls either for it. */
  private readonly answering = new Set<SyntaxNode>();
  /** What `request` was last given, where the code gives it something. */
  private readonly given = new Map<SyntaxNode, boolean>();

  /** @param importedFrom - The module each name of the file was imported from, as the walk learns them. */
  constructor(private readonly scopes: PythonScopes, private readonly importedFrom: ReadonlyMap<string, string>) {}

  /** `request = self.context["request"]`, `request = urllib.request.Request(url)`: whether the name is a request to answer from here on. */
  named(target: SyntaxNode, value: SyntaxNode): void {
    if (target.type === 'identifier' && (target.text === 'request' || target.text === 'req')) this.given.set(this.scopes.giving(target), /(^|\.|_)request(\(\))?$/.test(value.text));
  }

  /** What an expression reads of the request (`request.args`, `await request.json()`, `self.get_argument('q')`); undefined when it reads none. */
  read(x: SyntaxNode): readonly CarriedValue[] | undefined {
    const member = x.type === 'call' ? x.childForFieldName('function') : x;
    if (member?.type !== 'attribute') return undefined;
    const object = member.childForFieldName('object')!;
    const name = member.childForFieldName('attribute')?.text ?? '';
    if (HANDLER_READS.test(name) && x.type === 'call' && object.text === 'self') {
      this.answering.add(this.scopes.giving(x));
      return SENT;
    }
    if (HANDLER_HOLDS.has(name) && object.type === 'identifier' && this.isServersHandler(object)) return SENT;
    const own = OWN_ADDRESS.has(name);
    if ((!own && !REQUEST_DATA.has(name)) || !this.isRequest(object)) return undefined;
    return own ? [{ itself: true }] : SENT;
  }

  /** Whether only a request runs a function: by what it reads, or because it is handed one of a framework's (`request: web.Request`). */
  answers(fn: SyntaxNode): boolean {
    return this.onRequests.has(fn) || this.answering.has(fn) || parametersOf(fn).some((p) => this.isFrameworks(classIn(p.type)));
  }

  /** Code asks another function for what that reads of the request: a request runs it too. */
  asked(at: SyntaxNode): void {
    this.answering.add(this.scopes.giving(at));
  }

  /** Whether a class is the one a web framework hands a request over as, and imported from it. */
  private isFrameworks(cls: string | undefined): boolean {
    return cls !== undefined && REQUEST_CLASS.test(cls) && FRAMEWORK.test(this.importedFrom.get(cls.split('.', 1)[0]!) ?? '');
  }

  /** Whether a name is what a method of a handler of the standard library's HTTP server calls its own object. */
  private isServersHandler(name: SyntaxNode): boolean {
    const fn = this.scopes.giving(name);
    if (fn.type !== 'function_definition' || ownName(fn) !== name.text) return false;
    if (!this.scopes.classCalledOn(name)?.childForFieldName('superclasses')?.namedChildren.some((b) => /HTTPRequestHandler$/.test(b.text))) return false;
    this.onRequests.add(fn);
    return true;
  }

  /** Whether an expression is the request itself: by the name frameworks give it, or the class a parameter is of; not one the code makes to send. */
  isRequest(e: SyntaxNode): boolean {
    const x = unwrapped(e);
    if (x.type === 'attribute') return x.childForFieldName('attribute')?.text === 'request' && /^(self|flask|bottle|quart|sanic|info\.context)$/.test(x.childForFieldName('object')!.text);
    if (x.type !== 'identifier') return false;
    const { scope } = this.scopes.nameOf(x);
    const p = this.scopes.parameterOf(scope, x.text)?.p;
    const type = classIn(p?.type);
    if (type !== undefined) {
      const module = this.importedFrom.get(type.split('.', 1)[0]!);
      return REQUEST_CLASS.test(type) && (module === undefined || FRAMEWORK.test(module));
    }
    if (x.text !== 'request' && x.text !== 'req') return false;
    const module = this.importedFrom.get(x.text);
    if (module !== undefined && p === undefined && /^(flask|quart|bottle)\b/.test(module)) this.onRequests.add(this.scopes.giving(x));
    return this.given.get(scope) !== false && (module === undefined || !/^(urllib|requests|http)\b/.test(module));
  }
}
