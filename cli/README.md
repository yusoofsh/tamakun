# Tamakun bulk email simulation

This small Bun and TypeScript CLI is the focused answer to the clarified hiring
exercise. It simulates personalizing and sending one promotional message to as
many as 1,000,000 synthetic recipients. It never connects to SMTP, an email
provider, or a real address.

## Run it

Prerequisite: [Bun](https://bun.sh/) 1.3 or newer. There are no dependencies to
install.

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

Run `bun run index.ts --help` for option limits and defaults. Invalid arguments
exit with status 2; an unexpected internal failure exits 1. A completed
simulation exits 0 even when the mock provider intentionally rejects some
recipients, because those rejections are measured outcomes rather than a CLI
failure.

## Design

`index.ts` contains the complete implementation. A generator yields one
`customer-N@example.invalid` recipient at a time. A fixed number of async
workers share that iterator, and each worker requests its next recipient only
after its current mock-provider call finishes. Therefore the program creates at
most `concurrency` worker promises and retains at most `concurrency` messages,
instead of creating one million messages or promises.

The mock provider waits for the configured latency and derives repeatable
success, transient-failure, or permanent-failure outcomes from the recipient
ID and attempt number. Twenty-five percent of simulated failures are classified
as permanent. Transient failures are retried up to `max-retries`; permanent
failures are never retried. `max-retries=2` means at most three total attempts.

Metrics report processed recipients, mock-provider accepts, final failures,
attempts, retries, elapsed time, throughput, and maximum active sends. “Sent”
means accepted by the mock provider, not delivered to an inbox.

## Representative benchmark

Measured once on the submission machine with Bun 1.3.14:

```bash
/usr/bin/time -l /Users/yusoofsh/.bun/bin/bun run index.ts \
  --recipients 1000000 --concurrency 100 --latency-ms 0 \
  --failure-rate 0 --max-retries 2 --dry-run
```

- Processed: 1,000,000
- Mock-provider accepts: 1,000,000
- Simulation elapsed time: 138.9 ms
- Simulation throughput: 7,201,403 recipients/s
- Maximum active sends: 100
- Peak resident memory: 83,492,864 bytes (about 79.6 MiB)
- Wall-clock time reported by `/usr/bin/time`: 0.17 seconds

This zero-latency run measures local generator, personalization, scheduling, and
metrics overhead. It does not estimate SMTP throughput, provider acceptance
capacity, network latency, or inbox delivery.

## Limitations

This is an in-memory simulator, not a production mail system. A real version
would need provider rate-limit handling, bounded retry backoff, durable campaign
state, idempotency keys, bounce and complaint processing, unsubscribe
suppression, and sender-domain configuration. The benchmark measures local
simulation overhead, not SMTP throughput or inbox delivery.
