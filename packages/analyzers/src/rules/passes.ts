/**
 * Questions about what a request passes through before a route's handler
 * (`EndpointFact.passes`). Each rule asks its own (does anything check the
 * body?), of every step on every way to the route, and is answered in one
 * of three: yes, no, or that it is not known. A rule that reports what is
 * missing speaks only of a route where the answer is no.
 *
 * A function of the project is read for what it does, whatever it is
 * called. A package's is known by the package (`package-purposes.ts`), and
 * one that is not there is not known.
 */

import type { EndpointFact, PassedFact, ProjectFacts, SymbolFact } from '@recurrsive/core';
import { viewsOf } from './framework.js';
import type { FactIndex, Rule } from './framework.js';
import { purposeOf } from './package-purposes.js';
import type { Purpose } from './package-purposes.js';

/** An answer nobody guesses: `unknown` where the code does not say. */
export type Answer = 'yes' | 'no' | 'unknown';

/** The answer for a request that has to pass several things: one yes is enough, and what is not known may be one. */
export function anyOf(answers: Iterable<Answer>): Answer {
  let all: Answer = 'no';
  for (const answer of answers) {
    if (answer === 'yes') return 'yes';
    if (answer === 'unknown') all = 'unknown';
  }
  return all;
}

/** The answer for a route that is reached in several ways: one way without is a way in. */
export function everyOf(answers: Iterable<Answer>): Answer {
  let all: Answer = 'yes';
  for (const answer of answers) {
    if (answer === 'no') return 'no';
    if (answer === 'unknown') all = 'unknown';
  }
  return all;
}

/**
 * Whether a request passes something, whichever way it reaches a route, by
 * what is asked of each step. Something that may or may not run there is not
 * known to. Where nothing reads what the framework runs first, nothing is
 * known to be passed.
 */
export function passes(e: EndpointFact, ask: (step: PassedFact) => Answer): Answer {
  if (!e.passes) return 'no';
  const asked = (step: PassedFact): Answer => {
    const answer = ask(step);
    return answer === 'yes' && step.maybe ? 'unknown' : answer;
  };
  return everyOf(e.passes.map((way) => anyOf(way.map(asked))));
}

/** The parts of a request a check is told to read by a word (`zValidator('query', schema)`, `celebrate({ params })`), or is named for (`query('page')`), and those that hold the body. */
const OTHER_PARTS: ReadonlySet<string> = new Set(['query', 'querystring', 'param', 'params', 'header', 'headers', 'cookie', 'cookies', 'signedCookies', 'response', 'path']);
const BODY_PARTS: ReadonlySet<string> = new Set(['body', 'json', 'form', 'formData', 'payload', 'requestBody']);

/** The words that say which part of a request a check reads: what it is made with, and its own name. */
const wordsOf = (step: PassedFact): string[] => [step.name.replace(/\(\)$/, ''), ...(step.with ?? [])];
const namesTheBody = (step: PassedFact): boolean => wordsOf(step).some((word) => BODY_PARTS.has(word));
/** Whether a check is told to read other parts of the request, and not the body. */
const readsAnotherPart = (step: PassedFact): boolean => !namesTheBody(step) && wordsOf(step).some((word) => OTHER_PARTS.has(word));

// ── Does anything check the body? ────────────────────────────────────────

/** What NestJS's own check of the body or do not; the rest of what it gives does something else. */
const NEST_COMMON = '@nestjs/common';
const CHECKS_DECLARED = 'ValidationPipe.transform';
/** It checks against a schema a parameter is given (`@Body({ schema })`) or its class carries, which nothing here reads. */
const CHECKS_A_SCHEMA = 'StandardSchemaValidationPipe.transform';
const CHECKS_A_VALUE = /^Parse\w+Pipe\.transform$/;

type BodyParameter = NonNullable<EndpointFact['bodyParameters']>[number];

/** Whether a check a package gives checks the body, or the one value of it a parameter is given. */
function packageChecks(step: PassedFact, parameter: BodyParameter | undefined): Answer {
  const name = step.name.replace(/\(\)$/, '');
  if (step.package === NEST_COMMON) {
    if (CHECKS_A_VALUE.test(name)) return 'yes';
    // It checks what it is handed against the class it is declared as, and lets through what is declared as none
    if (name === CHECKS_DECLARED) return parameter === undefined || parameter.declares === undefined ? 'unknown' : parameter.declares === 'class' ? 'yes' : 'no';
    return name === CHECKS_A_SCHEMA ? 'unknown' : 'no';
  }
  const purpose = purposeOf(step.package!, name);
  // Whatever it does, a check of a body has to be told what the body is
  if (purpose === undefined) return step.toldNothing ? 'no' : 'unknown';
  return purpose === 'checks' && !readsAnotherPart(step) ? 'yes' : 'no';
}

/** Whether a function a request's body is handed to checks it there: the call followed as the call graph follows any, one call on. */
function checksWhereHanded(handedTo: EndpointFact['bodyHandedTo'], file: string, from: string, ix: FactIndex): boolean {
  return (handedTo ?? []).some((handed) => ix.callGraph.resolve(file, from, handed.to).some((reached) => {
    const checked = ix.symbol(reached)?.checksHanded?.find((c) => c.parameter === handed.argument);
    return checked !== undefined && (handed.property === undefined || checked.properties?.includes(handed.property) === true);
  }));
}

/** What a function of the project takes the body from, or is handed it as: a pipe is handed the value, everything else the request. */
function functionChecks(fn: SymbolFact, step: PassedFact, ix: FactIndex): Answer {
  if (step.name.endsWith('.transform')) return fn.checksHanded?.some((c) => c.parameter === 0) ? 'yes' : 'no';
  const file = fn.loc.file;
  const from = fn.qualifiedName.slice(file.length + 1);
  if (fn.takesBody?.asTold) return readsAnotherPart(step) ? 'no' : namesTheBody(step) ? 'yes' : 'unknown';
  if (fn.takesBody) return (fn.takesBody.checked || checksWhereHanded(fn.takesBody.handedTo, file, from, ix)) && !readsAnotherPart(step) ? 'yes' : 'no';
  // It may leave the check to a function it calls, or give what a package makes (`(schema) => celebrate({ body: schema })`)
  const checking = ix.callGraph.callsOf(fn.qualifiedName).filter((edge) => ix.symbol(edge.to)?.takesBody?.checked === true);
  if (checking.length > 0) return checking.some((edge) => !edge.guessed) ? 'yes' : 'unknown';
  return purposesCalled(ix, fn.qualifiedName).has('checks') ? 'yes' : 'no';
}

/** What the packages each function of a project calls are for, read once for a project. */
const purposesOf = new WeakMap<FactIndex, Map<string, Set<Purpose>>>();
function purposesCalled(ix: FactIndex, fn: string): ReadonlySet<Purpose> {
  let called = purposesOf.get(ix);
  if (!called) {
    purposesOf.set(ix, called = new Map());
    const from = new Map<string, { packageName: string; exported: string }>();
    for (const imp of ix.facts.imports) if (imp.kind === 'package' && imp.packageName) for (const [local, exported] of Object.entries(imp.bindings ?? {})) from.set(`${imp.file}\0${local}`, { packageName: imp.packageName, exported });
    for (const call of ix.facts.calls) {
      const [root, ...members] = call.to.split('.');
      const taken = from.get(`${call.loc.file}\0${root}`);
      const purpose = taken && purposeOf(taken.packageName, [taken.exported, ...members].join('.'));
      if (purpose === undefined) continue;
      const key = `${call.loc.file}#${call.from}`;
      called.set(key, (called.get(key) ?? new Set()).add(purpose));
    }
  }
  return called.get(fn) ?? NOTHING;
}
const NOTHING: ReadonlySet<Purpose> = new Set();

/** Whether something a request passes checks the body, or the one value of it a parameter is given. */
function stepChecksBody(step: PassedFact, parameter: BodyParameter | undefined, ix: FactIndex): Answer {
  if (step.beforeBody || (step.parameter !== undefined && step.parameter !== parameter?.at)) return 'no';
  if (step.package !== undefined) return packageChecks(step, parameter);
  // A function of another package of the workspace is the call graph's to find
  const name = step.name.replace(/\(\)$/, '');
  const nodes = step.runs !== undefined ? [step.runs] : name === '' || name.includes('.') ? [] : ix.callGraph.resolve(step.loc.file, '', name);
  const functions = nodes.flatMap((node) => ix.symbol(node) ?? []);
  return functions.length > 0 ? anyOf(functions.map((fn) => functionChecks(fn, step, ix))) : 'unknown';
}

/** Whether something a request passes before the handler checks its body, whichever way it comes: each value of it, where the handler is given several. */
function bodyCheckedFirst(e: EndpointFact, ix: FactIndex): Answer {
  const parameters = e.bodyParameters?.length ? e.bodyParameters : [undefined];
  return everyOf(parameters.map((parameter) => passes(e, (step) => stepChecksBody(step, parameter, ix))));
}

/** Whether a function of the project that a handler hands the body to checks what it is handed there, one call from the handler and no further. */
function checkedOneCallOn(e: EndpointFact, ix: FactIndex): boolean {
  const file = (e.handlerLoc ?? e.loc).file;
  return checksWhereHanded(e.bodyHandedTo, file, e.handler?.startsWith(`${file}#`) ? e.handler.slice(file.length + 1) : '<module>', ix);
}

/** Whether anything checks the body a route takes: the route's own declaration, its handler, a function the handler hands it to, or what the request passes first. */
export const bodyChecked = (e: EndpointFact, ix: FactIndex): Answer => (e.hasValidation || checkedOneCallOn(e, ix) ? 'yes' : bodyCheckedFirst(e, ix));

/** The languages whose code says what checks a body. */
export const BODY_CHECKS_READ: NonNullable<Rule['languages']> = ['js', 'python'];

/** Whether something checks the body of each route that takes one, for the routes in the languages it is read in. */
export function bodiesChecked(facts: ProjectFacts): ReadonlyMap<EndpointFact, Answer> {
  const { facts: its, index } = viewsOf(facts).of({ languages: BODY_CHECKS_READ });
  return new Map(its.endpoints.filter((e) => e.readsBody === 'present').map((e) => [e, bodyChecked(e, index)]));
}
