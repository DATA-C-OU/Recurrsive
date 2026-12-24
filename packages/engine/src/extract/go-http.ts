/**
 * The HTTP requests a Go file sends with the standard library, and whether
 * one may wait without end: a client's `Timeout`, or a context with a
 * deadline, ends it. The client every package function uses has neither,
 * unless the program gives it one.
 */

import type { Presence } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';
import type { GoScopes } from './go-scopes.js';
import { argumentsOf, calleeOf, functionAround, keyedValue, lastName, listedIn, literalElement, operandOf, pointedAt, typeName } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** What sends a request, on the package and on a client: `http.Get(url)`, `client.Do(req)`. */
const SENDS = /^(Get|Head|Post|PostForm|Do)$/;
const CLIENT = 'net/http.Client';
/** What the whole program shares: a value given to it, or to a field of it, is given to every request that uses it. */
const DEFAULT_CLIENT = 'net/http.DefaultClient';
const SHARED = /^net\/http\.Default(Client|Transport)$/;
/** What bounds a transport's wait for an answer to begin. */
const WAITS = 'ResponseHeaderTimeout';
/** A field given more values than this is no client, or a file made to have them. */
const MOST_VALUES = 20;
/** A context made of another is followed through this many. */
const MOST_MADE = 4;

export interface GoRequest {
  /** What says where it goes: the address, or that of the request that was made of it. */
  address: SyntaxNode | undefined;
  timeout: Presence;
  /** It is sent by the client the whole program shares, and nothing else ends it. */
  byDefault?: true;
}

/** What several ways to one place say together: what they all say, or that it is not known. */
const together = (each: readonly Presence[]): Presence => (each.length > 0 && each.every((p) => p === each[0]) ? each[0]! : 'unknown');

export class GoRequests {
  /** What is given to what an object keeps, by its type and the name (`Server.client`), and to a part of a variable, by where that is declared (`@120.Timeout`). */
  private kept: Map<string, SyntaxNode[]> | undefined;

  constructor(private readonly root: SyntaxNode, private readonly scopes: GoScopes) {}

  /** The request a call sends, when it sends one. */
  sentBy(call: SyntaxNode): GoRequest | undefined {
    const { scopes } = this;
    const callee = calleeOf(call);
    const operand = operandOf(callee);
    const method = lastName(callee) ?? '';
    if (!operand || !SENDS.test(method)) return undefined;
    const direct = scopes.packageOf(operand) === 'net/http';
    const client = direct ? undefined : pointedAt(operand);
    const isShared = direct || (client !== undefined && scopes.packageFunction(client) === DEFAULT_CLIENT);
    if (!isShared && (client === undefined || scopes.typeOf(client) !== CLIENT)) return undefined;
    if (direct && method === 'Do') return undefined;
    const [first] = argumentsOf(call);
    const waits = isShared ? 'absent' : this.timeoutOf(client!);
    const { address, ends } = method === 'Do' && first ? this.requestMade(first) : { address: first, ends: 'absent' as const };
    const timeout = waits === 'present' || ends === 'present' ? 'present' : waits === 'absent' && ends === 'absent' ? 'absent' : 'unknown';
    return { address, timeout, ...(isShared && timeout === 'absent' ? { byDefault: true as const } : {}) };
  }

  /** Whether a value given somewhere is given to what the whole program sends requests by: `http.DefaultClient.Timeout = …`. */
  setsShared(target: SyntaxNode): boolean {
    for (let at: SyntaxNode | undefined = pointedAt(target); at; at = at.type === 'type_assertion_expression' ? pointedAt(at.childForFieldName('operand')!) : operandOf(at)) {
      if (SHARED.test(this.scopes.packageFunction(at) ?? '')) return true;
    }
    return false;
  }

  /** Where a request goes, and whether its context ends it: `http.NewRequestWithContext(ctx, …)`, `req.WithContext(ctx)`. */
  private requestMade(request: SyntaxNode, deep = MOST_MADE): { address: SyntaxNode | undefined; ends: Presence } {
    const each = this.scopes.origins(request).map((made): { address: SyntaxNode | undefined; ends: Presence } => {
      // Made elsewhere: it may carry a context with a deadline
      if (made?.type !== 'call_expression' || deep === 0) return { address: undefined, ends: 'unknown' };
      const args = argumentsOf(made);
      const callee = calleeOf(made);
      const by = this.scopes.packageFunction(callee);
      if (by === 'net/http.NewRequest') return { address: args[1], ends: 'absent' };
      if (by === 'net/http.NewRequestWithContext') return { address: args[2], ends: this.deadlineOf(args[0]) };
      const on = operandOf(callee);
      if (!on || !/^(WithContext|Clone)$/.test(lastName(callee) ?? '')) return { address: undefined, ends: 'unknown' };
      return { address: this.requestMade(on, deep - 1).address, ends: this.deadlineOf(args[0]) };
    });
    const addresses = new Set(each.map((e) => e.address));
    return { address: addresses.size === 1 ? each[0]!.address : undefined, ends: together(each.map((e) => e.ends)) };
  }

  /** Whether a client ends a request that takes too long, as far as the file says. */
  private timeoutOf(client: SyntaxNode): Presence {
    const isField = client.type === 'selector_expression';
    const field = isField ? this.givenTo(this.scopes.typeOf(operandOf(client)!) ?? '', lastName(client) ?? '') : [client];
    if (field.length > MOST_VALUES) return 'unknown';
    const made = together(field.flatMap((value) => this.scopes.origins(value)).map((value) => this.clientMade(value)));
    // Set after it was made, here or by a function it is handed to for that: `client.Timeout = timeout`, `configure(client)`
    const on = isField ? CLIENT : this.variable(client);
    return made === 'absent' && (['Timeout', 'Transport'].some((set) => this.givenTo(on, set).length > 0) || this.isHandedOver(client)) ? 'unknown' : made;
  }

  /** What a variable is known by: where it is declared, so that two of one name are two. */
  private variable(e: SyntaxNode): string {
    const x = pointedAt(e);
    const given = x.type === 'identifier' ? this.scopes.givenTo(x) : undefined;
    return given ? `@${given.name.startIndex}` : x.text;
  }

  /** The same of a client as it is written: `&http.Client{Timeout: 10 * time.Second}`. */
  private clientMade(made: SyntaxNode | undefined): Presence {
    const { scopes } = this;
    if (!made) return 'unknown';
    if (scopes.packageFunction(made) === DEFAULT_CLIENT) return 'absent';
    if (made.type === 'call_expression') return calleeOf(made).text === 'new' && scopes.typeOf(made) === CLIENT ? 'absent' : 'unknown';
    if (made.type !== 'composite_literal') return 'unknown';
    // `Timeout: 0` is what a client without one has
    const timeout = keyedValue(made, 'Timeout');
    if (timeout && timeout.text !== '0') return 'present';
    const transport = keyedValue(made, 'Transport');
    if (!transport) return 'absent';
    // A transport of its own may bound the wait for an answer
    if (this.givenTo(this.variable(transport), WAITS).length > 0) return 'unknown';
    return together(scopes.origins(transport).map((written) =>
      (written?.type === 'composite_literal' && scopes.typeOf(written) === 'net/http.Transport' && !keyedValue(written, WAITS) ? 'absent' : 'unknown')));
  }

  /** Whether a context ends what is done with it: `absent` for one that never ends of itself, `unknown` for one from elsewhere. */
  private deadlineOf(context: SyntaxNode | undefined, deep = MOST_MADE): Presence {
    if (!context || deep === 0) return 'unknown';
    return together(this.scopes.origins(context).map((made): Presence => {
      const by = made?.type === 'call_expression' ? this.scopes.packageFunction(calleeOf(made)) : undefined;
      if (made === undefined || by === undefined) return 'unknown';
      if (/^context\.With(Timeout|Deadline)(Cause)?$/.test(by)) return 'present';
      if (/^context\.(Background|TODO)$/.test(by)) return 'absent';
      // What a context is made of may have a deadline: `context.WithCancel(ctx)`
      return /^context\.With(Cancel|Value)(Cause)?$/.test(by) ? this.deadlineOf(argumentsOf(made)[0], deep - 1) : 'unknown';
    }));
  }

  /** Whether a client is handed to a function for what that does with it: a call whose answer nothing takes. */
  private isHandedOver(client: SyntaxNode): boolean {
    const fn = functionAround(client);
    const look = (n: SyntaxNode): boolean => {
      const call = n.type === 'expression_statement' ? n.namedChildren[0] : undefined;
      return (call?.type === 'call_expression' && argumentsOf(call).some((a) => pointedAt(a).text === client.text)) || n.namedChildren.some(look);
    };
    return fn !== undefined && look(fn);
  }

  private givenTo(on: string, field: string): readonly SyntaxNode[] {
    if (!this.kept) {
      const kept = this.kept = new Map<string, SyntaxNode[]>();
      const look = (n: SyntaxNode): void => {
        if (n.type === 'assignment_statement') {
          const values = listedIn(n.childForFieldName('right'));
          listedIn(n.childForFieldName('left')).forEach((target, i) => {
            const operand = operandOf(target);
            const value = values[i] ?? values[0];
            if (!operand || !value) return;
            const type = this.scopes.typeOf(operand);
            if (type !== undefined) addUnder(kept, `${type}.${lastName(target) ?? ''}`, value);
            if (operand.type === 'identifier') addUnder(kept, `${this.variable(operand)}.${lastName(target) ?? ''}`, value);
          });
        } else if (n.type === 'composite_literal') {
          const type = this.scopes.fullType(typeName(n.childForFieldName('type')));
          for (const element of type === undefined ? [] : listedIn(n.childForFieldName('body'))) {
            if (element.type === 'keyed_element') addUnder(kept, `${type!}.${element.childForFieldName('key')!.text}`, literalElement(element.childForFieldName('value')!));
          }
        }
        for (const c of n.namedChildren) look(c);
      };
      look(this.root);
    }
    return this.kept.get(`${on}.${field}`) ?? [];
  }
}
