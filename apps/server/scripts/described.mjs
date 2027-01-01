#!/usr/bin/env node
/**
 * What the systems a team works in say of their own APIs, kept beside the
 * tests: of each call the product makes, which values it takes and what it
 * answers, read from the description its maker publishes. The tests hold
 * every request to it (connections.test.ts), so a stand-in cannot take what
 * the system would refuse.
 *
 *   node apps/server/scripts/described.mjs    (by hand, when a call is added; the makers' files are 25 MB)
 */

import { writeFileSync } from 'node:fs';
import { buildSchema, isInputObjectType, isObjectType, parse, print, visit } from 'graphql';
import { load } from 'js-yaml';

const TO = new URL('../src/__tests__/descriptions/', import.meta.url);

const OPEN_API = {
  github: {
    from: 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
    calls: ['GET /user', 'GET /repos/{owner}/{repo}', 'GET /repos/{owner}/{repo}/issues', 'POST /repos/{owner}/{repo}/issues', 'PATCH /repos/{owner}/{repo}/issues/{issue_number}',
      'POST /repos/{owner}/{repo}/issues/{issue_number}/comments', 'GET /repos/{owner}/{repo}/pulls', 'POST /repos/{owner}/{repo}/pulls'],
  },
  gitlab: {
    from: 'https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/api/openapi/openapi_v3.yaml',
    under: '/api/v4',
    calls: ['GET /user', 'GET /projects/{id}', 'GET /projects/{id}/issues', 'POST /projects/{id}/issues', 'PUT /projects/{id}/issues/{issue_iid}',
      'POST /projects/{id}/issues/{noteable_id}/notes', 'GET /projects/{id}/merge_requests', 'POST /projects/{id}/merge_requests'],
  },
  jira: {
    from: 'https://developer.atlassian.com/cloud/jira/platform/swagger-v3.v3.json',
    under: '/rest/api/3',
    calls: ['GET /myself', 'GET /project/search', 'GET /project/{projectIdOrKey}', 'GET /issue/createmeta/{projectIdOrKey}/issuetypes', 'GET /issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}',
      'POST /issue', 'GET /issue/{issueIdOrKey}', 'POST /issue/{issueIdOrKey}/comment', 'GET /issue/{issueIdOrKey}/transitions', 'POST /issue/{issueIdOrKey}/transitions'],
  },
};
const LINEAR = 'https://raw.githubusercontent.com/linear/linear/master/packages/sdk/src/schema.graphql';

const read = async (from) => {
  const res = await fetch(from);
  if (!res.ok) throw new Error(`${from} answered ${res.status}`);
  return res.text();
};

/** What of a description of a value is held to: its kind, the words it may be, and its fields, a few levels in. */
function shapeOf(schemas, schema, depth = 0) {
  const resolved = (one) => { let at = one ?? {}; while (at.$ref) at = schemas[at.$ref.split('/').pop()] ?? {}; return at; };
  let its = resolved(schema);
  const among = (its.oneOf ?? its.anyOf)?.map(resolved);
  // One of several: any of their kinds, with any of their fields, and none that has to be there
  if (among) its = { type: [...new Set(among.flatMap((one) => one.type ?? (one.properties ? 'object' : [])))], properties: Object.assign({}, its.properties, ...among.map((one) => one.properties)), items: among.find((one) => one.items)?.items };
  else if (its.allOf) { const all = its.allOf.map(resolved); its = { ...its, ...Object.assign({}, ...all), properties: Object.assign({}, its.properties, ...all.map((one) => one.properties)) }; }
  const shape = {};
  if (its.type?.length) shape.type = its.type;
  if (its.enum) shape.enum = its.enum;
  if (its.items && depth < 5) shape.items = shapeOf(schemas, its.items, depth + 1);
  if (its.required?.length) shape.required = its.required;
  if (Object.keys(its.properties ?? {}).length > 0 && depth < 5) shape.properties = Object.fromEntries(Object.entries(its.properties).map(([name, one]) => [name, shapeOf(schemas, one, depth + 1)]));
  return shape;
}

const contentOf = (body) => Object.values(body?.content ?? {})[0]?.schema;

for (const [system, { from, under = '', calls }] of Object.entries(OPEN_API)) {
  const text = await read(from);
  const described = from.endsWith('.yaml') ? load(text) : JSON.parse(text);
  const schemas = described.components.schemas;
  const kept = Object.fromEntries(calls.map((call) => {
    const [method, path] = call.split(' ');
    const operation = described.paths[under + path]?.[method.toLowerCase()];
    if (!operation) throw new Error(`${system} does not describe ${call}`);
    const resolved = (operation.parameters ?? []).map((p) => (p.$ref ? described.components.parameters[p.$ref.split('/').pop()] : p));
    const answer = operation.responses['200'] ?? operation.responses['201'] ?? operation.responses['204'];
    const schema = contentOf(operation.requestBody);
    return [call, {
      query: resolved.filter((p) => p.in === 'query').map((p) => p.name),
      ...(schema ? { body: shapeOf(schemas, schema) } : {}),
      answers: Object.keys(operation.responses).filter((status) => status.startsWith('2')).map(Number),
      answer: only(shapeOf(schemas, contentOf(answer))),
    }];
  }));
  writeFileSync(new URL(`${system}.json`, TO), `${JSON.stringify({ from, version: described.info.version, license: described.info.license?.name, calls: kept })}\n`);
  console.log(`${system}: ${calls.length} calls, ${described.info.version}`);
}

/** Of an answer, the names of its fields, a few levels in: what a stand-in may say. */
function only(shape, depth = 0) {
  if (shape.items) return { items: only(shape.items, depth) };
  return shape.properties && depth < 3 ? { properties: Object.fromEntries(Object.entries(shape.properties).map(([name, one]) => [name, only(one, depth + 1)])) } : {};
}

// Linear's schema, of it the types the questions in linear.ts touch: its text is 1.6 MB
const { QUESTIONS: questions } = await import(new URL('../dist/connections/linear.js', import.meta.url).href);
const schema = buildSchema(await read(LINEAR));
const used = new Map();
const note = (type, field) => used.set(type.name, (used.get(type.name) ?? new Set()).add(field));
const bare = (type) => { let its = type; while (its.ofType) its = its.ofType; return its; };
const inputs = new Set();
function walk(selections, type) {
  for (const { name, arguments: args = [], selectionSet } of selections) {
    const field = type.getFields()[name.value];
    if (!field) throw new Error(`Linear's ${type.name} has no ${name.value}`);
    note(type, name.value);
    for (const a of args) inputs.add(bare(field.args.find((one) => one.name === a.name.value)?.type));
    if (selectionSet) walk(selectionSet.selections, bare(field.type));
  }
}
for (const text of questions) {
  for (const definition of parse(text).definitions) walk(definition.selectionSet.selections, definition.operation === 'mutation' ? schema.getMutationType() : schema.getQueryType());
}
const printed = [];
for (const [name, fields] of used) {
  const type = schema.getType(name);
  if (!isObjectType(type)) continue;
  printed.push(print(visit(type.astNode, {
    ObjectTypeDefinition: (node) => ({ ...node, description: undefined, interfaces: [], directives: [], fields: node.fields.filter((f) => fields.has(f.name.value)) }),
    FieldDefinition: (node) => ({ ...node, description: undefined, directives: [] }),
    InputValueDefinition: (node) => ({ ...node, description: undefined, directives: [] }),
  })).replace(/""".*?"""\n?/gs, ''));
}
// An argument of a kind nothing here gives is a value of its name alone
const named = new Set([...printed.join('\n').matchAll(/:\s*\[?(\w+)/g)].map((m) => m[1]));
for (const input of inputs) {
  if (!isInputObjectType(input)) continue;
  printed.push(`input ${input.name} {\n${Object.values(input.getFields()).filter((f) => !isInputObjectType(bare(f.type))).map((f) => `  ${f.name}: ${f.type}`).join('\n')}\n}`);
  for (const f of Object.values(input.getFields())) named.add(bare(f.type).name);
}
const there = new Set([...printed.join('\n').matchAll(/^(?:type|input) (\w+)/gm)].map((m) => m[1]));
const scalars = [...named].filter((n) => !there.has(n) && !['String', 'Int', 'Float', 'Boolean', 'ID'].includes(n)).sort();
writeFileSync(new URL('linear.graphql', TO), `# From ${LINEAR}: the types and fields the product asks for (apps/server/scripts/described.mjs)\n\n${printed.join('\n\n')}\n\n${scalars.map((s) => `scalar ${s}`).join('\n')}\n`);
console.log(`linear: ${questions.length} questions, ${used.size} types`);
