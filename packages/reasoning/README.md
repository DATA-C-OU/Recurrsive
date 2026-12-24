# @recurrsive/reasoning

Language-model readings of what the deterministic pipeline (`@recurrsive/engine`)
finds. The model reads the rules' findings and numbers; it never finds, scores,
ranks or estimates anything, and an answer with a figure that is not in its
input is rejected.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## What it does

`explainOpportunities(opportunities, adapter, options)` asks the model about
the opportunities it is given (four at a time), or those `select` picks: the
server and MCP ask about every open one, in rank order:

- **Input**: the opportunity's title, rule id (so a suppression it suggests
  names the rule), findings, rule rationale and guidance, up to forty
  locations, the numbered code at up to six of them: the whole construct the
  rule found (a call with its arguments, a function, an import, a dependency's
  line, a file) with three lines either side, at most 60 lines each, a longer
  one as its beginning and end with the omitted lines named
  (read by the engine's `Checkout`: only regular files inside the checkout,
  never through a symbolic link, credentials redacted), the impact measured from runtime evidence
  when there is one, the priority formula with its inputs, the effort estimate
  with its formula, and the risk of the change (never its rank, which moves
  with other opportunities).
- **Output**, through structured outputs, validated with zod: a summary; a
  reading of each location whose code it was shown (`confirmed`,
  `likely_false_positive` or `unclear`, with a reason; every shown location
  exactly once); what its priority is made of and whether the project makes it
  more or less urgent than its rank; what the effort consists of and whether
  the estimate looks low or high; an ordered fix plan; caveats. An answer
  containing a figure that is not in the input (`ungroundedFigures`) is
  rejected; the model gets one more try, told why. A refusal or a truncated
  answer is a failure, never a partial explanation.
- **Reuse**: each explanation carries the SHA-256 of its input. While the
  input is unchanged the explanation is reused and the model is not asked
  again; once it changes (the code, the locations, the evidence, the measured
  impact or the rules' numbers), `withoutStaleExplanations` drops it.
- **Progress**: `onProgress(done, total)` after each opportunity.

`briefProject(source, adapter, options)` writes the brief of one analysis:
given the opportunities (open ones in rank order with their numbers, the health
points their findings add and their explanations; decided ones counted), the
findings and the health index with the previous one, the model says where to
start (and why, when that differs from the rank), which opportunities look like
noise here and what drives the health index. It may name only open
opportunities; prose names them by title. Reused while its input is unchanged
(`briefStillStands` tells whether a brief still describes an analysis). Never
throws: a failure comes back with its reason.

`explainEntity(context, adapter)` explains one knowledge-graph entity, with
the same validation.

## Models

`createLLMAdapter({ llm_provider, llm_model, llm_api_key, llm_base_url? })`:
Claude through the official Anthropic SDK (`claude-opus-5-5` by default,
explicit effort, no sampling parameters, server-side refusal fallbacks, typed
errors), or an OpenAI-compatible endpoint (OpenAI, Azure, Ollama, vLLM,
LiteLLM, OpenRouter, Google).

## Development

```bash
pnpm --filter @recurrsive/reasoning test
pnpm --filter @recurrsive/reasoning build
```

## License

[Apache-2.0](../../LICENSE)
