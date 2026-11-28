# Recurrsive Configuration Examples

This directory contains example configuration files for different use cases.

## Files

| File | Description |
|------|-------------|
| `config.yaml` | Full reference configuration with all options documented |
| `basic-config.yaml` | Minimal configuration for a TypeScript project |
| `ai-project-config.yaml` | Configuration for AI/ML projects |
| `enterprise-config.yaml` | Enterprise configuration with governance and policies |
| `ci-pipeline.yaml` | GitHub Actions workflow for automated analysis |

## Usage

Copy any config file to your project root as `.recurrsive/config.yaml`:

```bash
cp examples/basic-config.yaml /path/to/project/.recurrsive/config.yaml
```

Language-model explanations are not configured in these files: the server
writes them when `RECURRSIVE_LLM_API_KEY` is set and explanations are on
(Settings → Analysis, or `include_reasoning` on `POST /api/v1/analyze`); the
CLI is offline.
