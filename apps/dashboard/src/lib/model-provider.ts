/** The model providers by the names people know. */
const NAMES: Readonly<Record<string, string>> = {
  anthropic: 'Anthropic', openai: 'OpenAI', azure: 'Azure OpenAI', google: 'Google', openrouter: 'OpenRouter', ollama: 'your own Ollama', vllm: 'your own vLLM', litellm: 'your LiteLLM proxy', compatible: 'the address an admin gave',
};

/** Who runs the model the server is configured with; any other by the name it was configured with. */
export const providerName = (provider: string): string => NAMES[provider] ?? provider;
