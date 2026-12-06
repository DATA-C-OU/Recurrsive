# Recurrsive examples

| File | What it is |
|------|------------|
| `config.yaml` | Reference configuration: every key `recurrsive analyze` reads, explained |
| `basic-config.yaml` | Every analyzer, Markdown report |
| `ai-project-config.yaml` | A product built on language models: the AI, reliability, security and API analyzers |
| `enterprise-config.yaml` | A backend service: every analyzer but the front-end one, SARIF report |
| `ci-pipeline.yaml` | GitHub Actions workflow using the Recurrsive action and code scanning |

Copy a config to your project as `.recurrsive/config.yaml`:

```bash
cp examples/basic-config.yaml /path/to/project/.recurrsive/config.yaml
```

Language-model explanations are not configured in these files: the server
writes them when `RECURRSIVE_LLM_API_KEY` is set and explanations are on
(Settings → Analysis, or `include_reasoning` on `POST /api/v1/analyze`); the
CLI is offline.
