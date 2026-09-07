---
name: wrangler
description: Cloudflare Workers CLI for deploying, developing, and managing Workers, KV, R2, D1, Vectorize, Hyperdrive, Workers AI, Containers, Queues, Workflows, Pipelines, and Secrets Store. Load before running wrangler commands to ensure correct syntax and best practices. Biases towards retrieval from Cloudflare docs over pre-trained knowledge.
---

# wrangler

Cloudflare Workers CLI for deploying, developing, and managing Workers, KV, R2, D1, Vectorize, Hyperdrive, Workers AI, Containers, Queues, Workflows, Pipelines, and Secrets Store. Load before running wrangler commands to ensure correct syntax and best practices. Biases towards retrieval from Cloudflare docs over pre-trained knowledge.

This entrypoint selects one focused workflow branch. Load the branch that matches the request; the other references are optional.

## Branch routing

- **Use when establishing scope, concepts, or prerequisites** (covers: Retrieval Sources): read [references/workflows/core.md](references/workflows/core.md).
- **Use when carrying out the task, procedure, or tool-specific work** (covers: KV (Key-Value Store)): read [references/workflows/implementation.md](references/workflows/implementation.md).
- **Use when checking results, handling failures, or completing delivery** (covers: Workflows): read [references/workflows/verification.md](references/workflows/verification.md).
