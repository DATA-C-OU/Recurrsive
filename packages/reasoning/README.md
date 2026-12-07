# @recurrsive/reasoning

Language-model explanations for the opportunities the deterministic pipeline
(`@recurrsive/engine`) finds. The model explains; it never finds, scores,
ranks or estimates anything.

## What it does

`explainOpportunities(opportunities, adapter, options)` asks the model to
explain the opportunities it is given (four at a time), or those `select`
picks: the server and MCP explain every open one, in rank order:

- **Input**: the opportunity's title, rule id (so a suppression it suggests
  names the rule), findings, rule rationale and guidance,
  up to forty locations, a few numbered lines of code around up to four of
  them (`readSourceExcerpt`, which reads only regular files inside the
  checkout and never follows a symbolic link), and the impact measured from
  runtime evidence when there is one.
- **Output**: a summary, an ordered fix plan and caveats, through structured
  outputs, validated with zod. An answer containing a figure that is not in
  the input (`ungroundedFigures`) is rejected; the model gets one more try,
  told why. A refusal or a truncated answer is a failure, never a partial
  explanation.
- **Reuse**: each explanation carries the SHA-256 of its input. While the
  input is unchanged the explanation is reused and the model is not asked
  again; once it changes (the code, the locations, the evidence or the
  measured impact), `withoutStaleExplanations` drops it.
- **Progress**: `onProgress(done, total)` after each opportunity.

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
