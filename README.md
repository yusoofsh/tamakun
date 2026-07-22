# Tamakun bulk email exercise

This repository contains two interpretations of a small bulk-email hiring task:

- **Final focused solution:** a reviewed Bun and TypeScript CLI in [`cli/`](./cli) that lazily personalizes up to 1,000,000 synthetic `example.invalid` recipients through a bounded worker pool and deterministic mock provider.
- **Initial exploration:** a rapid AI-assisted React/Vite dry-run MVP created before the scope was clarified. It remains available at [tamakun.yusoofsh.id/bulksendmail](https://tamakun.yusoofsh.id/bulksendmail/) but should not be read as production-ready campaign software.

No real email is sent by either implementation.

## Submission guide

- [Visual technical write-up](https://www.yusoofsh.id/static/tamakun)
- [Downloadable submission source](https://www.yusoofsh.id/static/tamakun/source.zip)
- [CLI implementation](./cli/index.ts)
- [Deterministic CLI tests](./cli/index.test.ts)
- [Complete visible AI-assisted workflow](./AI-CONVERSATION.md)

## Run the final CLI

[Bun](https://bun.sh/) 1.3 or newer is required. The CLI has no external dependencies.

```bash
cd cli
bun test
bun run index.ts \
  --recipients 1000000 \
  --concurrency 100 \
  --latency-ms 0 \
  --failure-rate 0 \
  --max-retries 2 \
  --dry-run
```

The benchmark in the write-up measures local simulation overhead, not SMTP throughput, provider capacity, or inbox delivery.

## Run the exploratory MVP locally

```bash
npm install
npm run dev
```

The Worker API is available at `/bulksendmail/api/dry-run`. `POST /bulksendmail/api/test-email` intentionally returns `503 EMAIL_NOT_CONFIGURED`.

## Verify the repository

```bash
npm run lint
npm run typecheck
npm run test
npm run build
cd cli && bun test
```

Cloudflare deployment and real email-provider configuration are intentionally outside this submission.
