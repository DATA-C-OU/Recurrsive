/**
 * AI-system rules: how the code calls language models.
 */

import { addUnder, appendAll, plural } from '@recurrsive/core';
import type { LlmCallFact } from '@recurrsive/core';
import type { Rule, RuleHit } from './framework.js';
import { perFile } from './framework.js';

/** What a file's model calls without an output limit are: `none` set no limit at all, `partly` set one on one branch of a condition only. */
function uncappedIn(file: string, none: number, partly: number): string {
  const said: string[] = [];
  if (none) said.push(`${plural(none, 'model call')} in ${file} ${none === 1 ? 'sets' : 'set'} no output token limit`);
  if (partly) said.push(`${plural(partly, 'model call')}${none ? '' : ` in ${file}`} ${partly === 1 ? 'sets' : 'set'} one on one branch of a condition and none on the other`);
  return `${said.join('; ')}.`;
}

const product = (calls: LlmCallFact[], isProduct: (f: string) => boolean): LlmCallFact[] =>
  calls.filter((c) => isProduct(c.loc.file));

const OBSERVABILITY_PACKAGES = [
  'langfuse', 'langfuse-node', '@langfuse/', 'helicone', '@helicone/', '@arizeai/', 'arize-phoenix', 'openinference',
  '@traceloop/', 'traceloop-sdk', 'langsmith', 'braintrust', 'weave', 'posthog-node', '@posthog/ai', 'openlit', 'portkey-ai',
  'agentops', 'logfire', '@opentelemetry/instrumentation-openai', 'opentelemetry-instrumentation-openai', '@ai-sdk/otel',
];

/**
 * Model identifiers the providers have retired (calls fail). Only retirements
 * announced on the providers' deprecation pages are listed.
 */
const RETIRED_MODELS: Array<{ re: RegExp; note: string }> = [
  { re: /^(text-davinci-00[123]|text-curie-001|text-babbage-001|text-ada-001|code-davinci-00[12]|davinci|curie|babbage|ada)$/, note: 'OpenAI legacy completions models, shut down 2024-01-04' },
  { re: /^gpt-3\.5-turbo-(0301|0613|16k-0613)$/, note: 'OpenAI gpt-3.5-turbo snapshots, shut down 2024-09-13' },
  { re: /^claude-(instant-)?1(\.\d)?(-100k)?$/, note: 'Anthropic Claude 1.x / Instant 1.x, retired' },
  { re: /^claude-2(\.[01])?$/, note: 'Anthropic Claude 2.0 / 2.1, retired' },
  { re: /^claude-3-sonnet-20240229$/, note: 'Anthropic Claude Sonnet 3, retired 2025-07-21' },
  { re: /^claude-3-5-sonnet-(20240620|20241022|latest)$/, note: 'Anthropic Claude Sonnet 3.5, retired 2025-10-22' },
  { re: /^claude-3-opus-(20240229|latest)$/, note: 'Anthropic Claude Opus 3, retired 2026-01-05' },
];

export const aiRules: Rule[] = [
  {
    id: 'ai.llm-call-without-timeout',
    languages: ['js', 'python'],
    title: 'LLM calls without a timeout',
    knownAs: ['model call timeout', 'CWE-1088'],
    category: 'reliability',
    severity: 'medium',
    precision: 0.85,
    basis: 'AST: a client constructed without a timeout (reported once: every call through it inherits the SDK default and is fixed there), or a call with no timeout/signal option whose provider has no such client in the repository',
    rationale: 'Without an explicit timeout the SDK default applies (10 minutes for the OpenAI and Anthropic SDKs). A slow or stalled model response then holds a request, a worker or a connection for that long, and users see a hang instead of a fallback.',
    fix: 'Set a timeout sized to the use case on the client (e.g. `new Anthropic({ timeout: 60_000 })`) or per request, and handle the timeout error with a fallback or a clear message.',
    effort: { baseHours: 1, perOccurrenceHours: 0.25 },
    quantifiableWith: ['LLM latency percentiles from Langfuse/Helicone/OTel traces'],
    check: (facts, ix) => {
      const clients = facts.llmClients.filter((c) => ix.isProduct(c.loc.file) && c.timeout === 'absent');
      // A call through a client without a timeout inherits it and is fixed at the client: count the client once, not every call
      const bareProviders = new Set(clients.map((c) => c.provider));
      const calls = product(facts.llmCalls, (f) => ix.isProduct(f)).filter((c) => c.timeout === 'absent' && !bareProviders.has(c.provider));
      const hits = perFile(calls, (file, l) => `${plural(l.length, `${l[0]!.provider} call`)} in ${file} ${l.length === 1 ? 'runs' : 'run'} without a timeout.`);
      for (const h of perFile(clients, (file, l) => `${plural(l.length, `${l[0]!.provider} client`)} constructed in ${file} without a timeout; every call through ${l.length === 1 ? 'it' : 'them'} inherits the SDK default.`)) {
        const existing = hits.find((x) => x.key === h.key);
        if (existing) appendAll(existing.locations, h.locations);
        else hits.push(h);
      }
      return hits;
    },
  },
  {
    id: 'ai.llm-call-without-output-cap',
    languages: ['js', 'python'],
    title: 'LLM calls without an output token limit',
    knownAs: ['max_tokens', 'token limit', 'runaway cost'],
    category: 'cost',
    severity: 'medium',
    precision: 0.9,
    basis: 'AST: no max_tokens / max_completion_tokens / maxOutputTokens argument on the call, one written as nothing (`undefined`, `null`, `None`), or one that a condition sets on one branch and leaves out on the other',
    rationale: 'Output tokens are the most expensive part of a model call and dominate latency. Without a cap, a single runaway generation can cost and take far more than intended, and cost per request becomes unbounded.',
    fix: 'Set an output cap (`max_tokens`, `max_completion_tokens` or `maxOutputTokens`, by the library) sized to the expected answer on every call, and alert when responses hit it (finish_reason "length" / stop_reason "max_tokens").',
    effort: { baseHours: 0.5, perOccurrenceHours: 0.25 },
    quantifiableWith: ['Per-call output token distribution and prices from Langfuse/Helicone usage data'],
    check: (facts, ix) => perFile(
      product(facts.llmCalls, (f) => ix.isProduct(f)).filter((c) => (c.maxTokens === 'absent' || c.maxTokens === 'partial') && !/embed/i.test(c.api)),
      (file, l) => uncappedIn(file, l.filter((c) => c.maxTokens === 'absent').length, l.filter((c) => c.maxTokens === 'partial').length),
    ),
  },
  {
    id: 'ai.unvalidated-structured-output',
    languages: ['js', 'python'],
    title: 'Model output parsed as JSON without schema validation',
    knownAs: ['structured output', 'JSON mode'],
    category: 'ai_quality',
    severity: 'medium',
    precision: 0.7,
    basis: 'AST: the answer of a model call is followed to JSON.parse (TypeScript and JavaScript: through the names that hold it, loops and callbacks over it, and a stream\'s chunks added up; a call that only shares a function with a JSON.parse of something else is not flagged), or the call shares a function with json.loads (Python), with no schema validation (zod, pydantic, structured outputs) in the same function',
    rationale: 'Models return malformed or off-schema JSON a small but non-zero fraction of the time. Unvalidated, that becomes runtime errors or silently wrong data downstream.',
    fix: 'Validate model output with a schema (zod `safeParse`, pydantic, or the provider\'s structured-output mode) and handle validation failures (retry with the error, or fall back).',
    effort: { baseHours: 1, perOccurrenceHours: 1 },
    check: (facts, ix) => perFile(
      product(facts.llmCalls, (f) => ix.isProduct(f)).filter((c) => c.unvalidatedJsonParse),
      (file, l) => `${plural(l.length, 'call site')} in ${file} ${l.length === 1 ? 'parses' : 'parse'} model output as JSON without validating it.`,
    ),
  },
  {
    id: 'ai.retired-model',
    languages: ['js', 'python'],
    title: 'Code references a retired model',
    knownAs: ['deprecated model', 'model sunset'],
    category: 'reliability',
    severity: 'high',
    precision: 0.95,
    basis: 'Exact match of a model literal against provider-announced retirements',
    rationale: 'Requests to retired models fail. Any path that still uses one is broken in production or will be on its next run.',
    fix: 'Move to a supported model, re-run your evaluation set against it, and keep model names in configuration so future migrations are a one-line change.',
    checkYourself: 'Run your evaluation set against the new model: an analysis reads its name, not its answers.',
    effort: { baseHours: 2, perOccurrenceHours: 0.5 },
    check: (facts, ix) => {
      const hits: RuleHit[] = [];
      for (const c of product(facts.llmCalls, (f) => ix.isProduct(f))) {
        const m = c.model && RETIRED_MODELS.find((r) => r.re.test(c.model!));
        if (m) hits.push({ key: `${c.loc.file}:${c.model}`, message: `${c.loc.file} calls \`${c.model}\` (${m.note}).`, locations: [c.loc], data: { model: c.model } });
      }
      return hits;
    },
  },
  {
    id: 'ai.model-hardcoded-in-many-places',
    languages: ['js', 'python'],
    title: 'Model identifier hard-coded across several files',
    knownAs: ['hard-coded model name'],
    category: 'developer_experience',
    severity: 'low',
    precision: 0.95,
    basis: 'Exact count of identical model literals across product files',
    rationale: 'Switching or A/B-testing models (for cost, quality or a deprecation) then needs edits in several places, and some call sites get missed.',
    fix: 'Read the model from one configuration point (per use case) and pass it to every call.',
    effort: { baseHours: 1, perOccurrenceHours: 0.25 },
    check: (facts, ix) => {
      const byModel = new Map<string, LlmCallFact[]>();
      for (const c of product(facts.llmCalls, (f) => ix.isProduct(f))) if (c.model) addUnder(byModel, c.model, c);
      return [...byModel.entries()]
        .filter(([, l]) => new Set(l.map((c) => c.loc.file)).size >= 3)
        .map(([model, l]) => ({ key: model, message: `\`${model}\` is hard-coded in ${new Set(l.map((c) => c.loc.file)).size} files.`, locations: l.map((c) => c.loc), data: { model } }));
    },
  },
  {
    id: 'ai.no-llm-observability',
    languages: ['js', 'python'],
    title: 'Model calls are not observable',
    knownAs: ['LLM tracing', 'token usage logging'],
    category: 'ai_quality',
    severity: 'medium',
    precision: 0.75,
    basis: 'No LLM observability/tracing dependency in any manifest (OpenTelemetry\'s instrumentations for model calls count), no call site that turns the SDK\'s telemetry on, and none that reads token usage',
    rationale: 'Without per-call traces (prompt, model, tokens, latency, errors) you cannot see cost per feature, catch quality regressions, debug bad answers, or measure the effect of a prompt or model change.',
    fix: 'Instrument model calls with an LLM observability tool (Langfuse, Helicone, Arize/OpenInference, OpenTelemetry GenAI conventions) or record usage, latency and outcome per call yourself.',
    effort: { baseHours: 4, perOccurrenceHours: 0.25 },
    check: (facts, ix) => {
      const calls = product(facts.llmCalls, (f) => ix.isProduct(f));
      if (calls.length === 0) return [];
      const deps = facts.packages.flatMap((p) => Object.keys({ ...p.dependencies, ...p.devDependencies }));
      const observed = deps.some((d) => OBSERVABILITY_PACKAGES.some((o) => (o.endsWith('/') ? d.startsWith(o) : d === o)));
      if (observed || calls.some((c) => c.readsUsage || c.telemetry)) return [];
      return [{ key: 'project', message: `${plural(calls.length, 'model call site')} and no tracing or usage capture.`, locations: calls.map((c) => c.loc) }];
    },
  },
  {
    id: 'ai.llm-call-unhandled',
    languages: ['js', 'python'],
    title: 'LLM calls without error handling at the call site',
    knownAs: ['model call error handling', 'rate limit errors'],
    category: 'reliability',
    severity: 'low',
    precision: 0.5,
    basis: 'AST: call not inside try/catch and not followed by .catch(); callers may still handle errors (not traced across functions)',
    rationale: 'Model APIs fail routinely (rate limits, overload, timeouts, content filters). Unhandled, those failures surface as 500s or crash background jobs instead of retries or a graceful message.',
    fix: 'Handle provider errors where the call is made or document the caller that does: retry transient errors (429/5xx/overloaded) with backoff and map the rest to a user-facing fallback.',
    effort: { baseHours: 1, perOccurrenceHours: 0.5 },
    check: (facts, ix) => perFile(
      product(facts.llmCalls, (f) => ix.isProduct(f)).filter((c) => !c.handled && !c.stream),
      (file, l) => `${plural(l.length, 'model call')} in ${file} ${l.length === 1 ? 'has' : 'have'} no local error handling.`,
    ),
  },
];
