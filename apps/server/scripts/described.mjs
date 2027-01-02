#!/usr/bin/env node
/**
 * What the systems a team works in say of their own APIs, kept beside the
 * tests: of each call the product makes, which values it takes and what it
 * answers, read from the description its maker publishes. The tests hold
 * every request to it (connections.test.ts), so a stand-in cannot take what
 * the system would refuse.
 *
 *   node apps/server/scripts/described.mjs [system …]    (by hand, when a call is added; all of the makers' files are 35 MB)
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
  bitbucket: {
    from: 'https://api.bitbucket.org/swagger.json',
    calls: ['GET /user', 'GET /repositories/{workspace}/{repo_slug}', 'GET /repositories/{workspace}/{repo_slug}/pullrequests', 'POST /repositories/{workspace}/{repo_slug}/pullrequests'],
  },
  azure: {
    from: ['core/7.1/core', 'wit/7.1/workItemTracking', 'git/7.1/git'].map((its) => `https://raw.githubusercontent.com/MicrosoftDocs/vsts-rest-api-specs/master/specification/${its}.json`),
    under: '/{organization}',
    lists: 'value', // described as a list, answered as `{ "count": 1, "value": […] }`
    calls: ['GET /_apis/projects', 'GET /_apis/projects/{projectId}', 'GET /{project}/_apis/wit/workitemtypes', 'GET /{project}/_apis/wit/workitemtypes/{type}/states',
      'POST /{project}/_apis/wit/workitems/${type}', 'GET /{project}/_apis/wit/workitems/{id}', 'PATCH /{project}/_apis/wit/workitems/{id}', 'POST /{project}/_apis/wit/workItems/{workItemId}/comments',
      'GET /{project}/_apis/git/repositories/{repositoryId}', 'GET /{project}/_apis/git/repositories/{repositoryId}/pullrequests', 'POST /{project}/_apis/git/repositories/{repositoryId}/pullrequests'],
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
  /** With all it is made of, each of which may be made of others. */
  const whole = (one) => { const { allOf = [], ...rest } = resolved(one); const all = allOf.map(whole); return { ...rest, ...Object.assign({}, ...all), properties: Object.assign({}, rest.properties, ...all.map((its) => its.properties)) }; };
  let its = resolved(schema);
  const among = (its.oneOf ?? its.anyOf)?.map(resolved);
  // One of several: any of their kinds, with any of their fields, and none that has to be there
  if (among) its = { type: [...new Set(among.flatMap((one) => one.type ?? (one.properties ? 'object' : [])))], properties: Object.assign({}, its.properties, ...among.map((one) => one.properties)), items: among.find((one) => one.items)?.items };
  else its = whole(its);
  const shape = {};
  // An object of which nothing is said is anything: Azure DevOps describes a value of any kind so
  const fields = Object.entries(its.properties ?? {});
  if (its.type?.length && !(its.type === 'object' && depth > 0 && fields.length === 0 && !its.additionalProperties)) shape.type = its.type;
  if (its.enum) shape.enum = its.enum;
  if (its.items && depth < 5) shape.items = shapeOf(schemas, its.items, depth + 1);
  // What tells one kind of answer from another is not asked of a request
  const required = (its.required ?? []).filter((name) => name !== its.discriminator);
  if (required.length > 0) shape.required = required;
  if (fields.length > 0 && depth < 5) shape.properties = Object.fromEntries(fields.map(([name, one]) => [name, shapeOf(schemas, one, depth + 1)]));
  return shape;
}

const asked = process.argv.slice(2);
const isAsked = (system) => asked.length === 0 || asked.includes(system);

/** A description as it is read here, whether it is OpenAPI 3 or the Swagger 2 before it. */
function readAs(text, from) {
  const its = from.endsWith('.yaml') ? load(text) : JSON.parse(text.replace(/^\uFEFF/, ''));
  const named = its.components ?? { schemas: its.definitions, parameters: its.parameters };
  return {
    version: its.info.version, license: its.info.license?.name, paths: its.paths, schemas: named.schemas,
    parametersOf: (operation) => (operation.parameters ?? []).map((p) => (p.$ref ? named.parameters[p.$ref.split('/').pop()] : p)),
    /** What is sent or answered: its schema, and the kinds of content it is sent as. */
    contentOf: (body) => (body?.schema ? { schema: body.schema } : { schema: Object.values(body?.content ?? {})[0]?.schema, kinds: Object.keys(body?.content ?? {}) }),
    consumed: (operation) => operation.consumes ?? its.consumes,
  };
}

for (const [system, { from, under = '', lists, calls }] of Object.entries(OPEN_API)) {
  if (!isAsked(system)) continue;
  const files = [from].flat();
  const all = await Promise.all(files.map(async (one) => readAs(await read(one), one)));
  const kept = Object.fromEntries(calls.map((call) => {
    const [method, path] = call.split(' ');
    const described = all.find((one) => one.paths[under + path]?.[method.toLowerCase()]);
    if (!described) throw new Error(`${system} does not describe ${call}`);
    const operation = described.paths[under + path][method.toLowerCase()];
    const parameters = described.parametersOf(operation);
    const answer = described.contentOf(operation.responses['200'] ?? operation.responses['201'] ?? operation.responses['204']);
    const { schema, kinds } = described.contentOf(operation.requestBody ?? parameters.find((p) => p.in === 'body'));
    const answers = only(shapeOf(described.schemas, answer.schema));
    // A value it has to be given, and that its words name: Azure DevOps' `api-version`
    const given = Object.fromEntries(parameters.flatMap((p) => { const its = p.in === 'query' && p.required && /should be set to '([^']+)'/.exec(p.description ?? '')?.[1]; return its ? [[p.name, its]] : []; }));
    const body = schema && shapeOf(described.schemas, schema);
    // Fields its words name and its schema does not: Bitbucket's "* `description` - a string"
    for (const [, name, type] of (operation.description ?? '').matchAll(/^\* `(\w+)` - (?:an? )?(string|boolean|integer)\b/gm)) if (body?.properties) body.properties[name] ??= { type };
    return [call, {
      query: parameters.filter((p) => p.in === 'query').map((p) => p.name),
      ...(Object.keys(given).length > 0 ? { given } : {}),
      ...(schema ? { takes: kinds ?? described.consumed(operation), body } : {}),
      answers: Object.keys(operation.responses).filter((status) => status.startsWith('2')).map(Number),
      answer: lists && answers.items ? { properties: { count: {}, [lists]: answers } } : answers,
    }];
  }));
  writeFileSync(new URL(`${system}.json`, TO), `${JSON.stringify({ from, version: all[0].version, license: all[0].license, calls: kept })}\n`);
  console.log(`${system}: ${calls.length} calls, ${all[0].version}`);
}

/** Of an answer, the names of its fields, a few levels in: what a stand-in may say. */
function only(shape, depth = 0) {
  if (shape.items) return { items: only(shape.items, depth) };
  return shape.properties && depth < 3 ? { properties: Object.fromEntries(Object.entries(shape.properties).map(([name, one]) => [name, only(one, depth + 1)])) } : {};
}

if (!isAsked('linear')) process.exit();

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
