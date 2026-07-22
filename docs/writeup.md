# Tamakun bulk email simulation

## 1. Task and assumptions

The exercise asks how I would send one promotional message to a list of one
million customers, personalize it with each customer's name, and finish as fast
as reasonably possible. The recruiter clarified that actual SMTP or provider
integration is unnecessary and that no real recipient may be contacted.

The final answer is therefore a small Bun and TypeScript command-line
simulation. It assumes that a real provider would expose an asynchronous send
operation. The program models that boundary with a deterministic mock, uses
only `example.invalid` recipient addresses, and requires `--dry-run`. There is
no network call, SMTP client, credential, database, queue service, or real email
path in the implementation.

The goal is to demonstrate the important mechanics without pretending that a
local simulation is a production mail platform: lazy input, bounded
concurrency, retry classification, accounting, and measurable resource use.

## 2. From the broader MVP to a smaller answer

My first interpretation was broader than the clarified assignment. I created a
React and Cloudflare web MVP that presents a campaign composer, email preview,
batch progress, and deterministic proof for one million synthetic recipients.
It remains available at
[tamakun.yusoofsh.id/bulksendmail](https://tamakun.yusoofsh.id/bulksendmail).

That web MVP was a rapid, substantially AI-assisted exploration of a possible
product experience. It showed how a user might rehearse a campaign, but it was
larger than the engineering exercise required and was not initially audited
line by line to a production standard. It should not be described as
production-ready.

After clarification, the better response was to reduce scope. The final CLI
focuses on the sending loop itself. It leaves the deployed MVP unchanged and
does not reuse its Cloudflare Worker, browser workers, paid Queue proposal, or
UI. This separation makes the reviewed answer easier to run, read, test, and
defend.

## 3. Final CLI design

The complete implementation is in `cli/index.ts`. It deliberately stays in one
file so a reviewer can follow the whole control flow without navigating an
abstraction hierarchy.

### Lazy recipients

A generator yields recipient IDs from 1 to the configured count. A message is
built only when a worker asks for the next ID. The address is always
`customer-N@example.invalid`, and the visible name is `Customer N`. The message
subject and body interpolate that name.

The generator is never spread into an array. The program therefore does not
retain one million recipients or one million messages.

### Bounded worker pool

The program creates `min(concurrency, recipients)` worker promises. All workers
share the generator. JavaScript runs each `iterator.next()` call synchronously,
so every ID is claimed exactly once before a worker awaits the provider.

Each worker follows this loop:

```text
request one recipient
build one message
await one mock-provider attempt
retry only if the result is transient and retries remain
record the final outcome
request the next recipient
```

This creates natural backpressure without a separate queue: a worker cannot
pull another recipient while its current provider operation is pending. At
most `concurrency` provider calls, worker promises, and live message objects
exist at once. Memory use is therefore bounded by concurrency rather than by
the one-million-recipient population.

### Mock provider and failures

The mock provider optionally waits for `latency-ms`. It then hashes the
recipient ID and attempt number into a repeatable fraction. If that value falls
outside the configured failure rate, the provider returns an accepted result.
If it falls inside, a second deterministic value classifies the failure: 25%
of simulated failures are permanent and the rest are transient.

Permanent failures are recorded immediately and never retried. Transient
failures are retried up to `max-retries`. The option counts retries after the
first attempt, so `--max-retries 2` permits at most three total attempts. The
simulator retries immediately; a real provider adapter would normally add
provider-aware exponential backoff and jitter.

Because outcomes are derived from IDs rather than call order or
`Math.random()`, the same configuration produces the same counts even when
async scheduling order changes.

### Metrics and exit behavior

The CLI reports processed recipients, mock-provider accepts, final failures,
attempts, retries, elapsed time, throughput, and maximum active sends. Two
simple invariants make lost work visible:

```text
sent + failed = processed
processed = configured recipients
```

“Sent” means accepted by the mock provider. It does not mean inbox delivery.
A completed simulation exits 0 even when configured mock failures occur,
because those are measured campaign outcomes. Invalid arguments exit 2, and an
unexpected internal error exits 1.

## 4. Tests

The suite uses Bun's built-in test runner and has eight focused tests:

1. message personalization and the reserved recipient address;
2. observed provider concurrency never exceeds the configured limit;
3. a transient failure is retried and can succeed;
4. a permanent failure is not retried;
5. retry exhaustion stops at the configured limit;
6. every recipient is accounted for and mock outcomes are deterministic;
7. zero recipients terminate with zero work;
8. unsafe or invalid arguments are rejected, including a missing `--dry-run`.

The concurrency test uses an asynchronous fake provider that records live
calls rather than asserting an implementation detail. Retry tests inject small
scripted providers, so no test depends on random timing or external I/O.

During benchmark preparation, the first zero-failure run exposed a signed
32-bit conversion error in the deterministic hash: values with the high bit set
became negative and incorrectly passed the failure comparison. A regression
assertion first reproduced the bug, the conversion was made explicitly
unsigned, and all eight tests passed before the benchmark was rerun. The
invalid run is not used as performance evidence.

## 5. Representative benchmark

The one requested benchmark used Bun 1.3.14 and this exact command:

```bash
/usr/bin/time -l /Users/yusoofsh/.bun/bin/bun run index.ts \
  --recipients 1000000 --concurrency 100 --latency-ms 0 \
  --failure-rate 0 --max-retries 2 --dry-run
```

The successful run reported:

| Measure | Result |
| --- | ---: |
| Recipients processed | 1,000,000 |
| Mock-provider accepts | 1,000,000 |
| Final failures | 0 |
| Maximum active sends | 100 |
| Simulation elapsed time | 138.9 ms |
| Simulation throughput | 7,201,403 recipients/s |
| Wall-clock time | 0.17 s |
| Peak resident memory | 83,492,864 bytes (about 79.6 MiB) |

This is a zero-latency application-overhead benchmark. It measures lazy
generation, personalization, promise scheduling, mock-provider calls, and
metrics on one local machine. It says nothing about real SMTP throughput,
provider rate limits, network latency, provider acceptance, spam filtering, or
inbox delivery. With real latency, throughput would be dominated by provider
limits and the configured concurrency.

## 6. Limitations and production considerations

The simulation intentionally keeps all counters in memory. If the process
stops, progress is lost. A real campaign would need durable campaign state and
an idempotency key for each recipient so a retry after an ambiguous provider
response does not create a duplicate email.

A production integration would also need provider-specific rate limiting and
backoff, safe credential handling, bounce and complaint processing,
unsubscribe suppression, sender verification, SPF/DKIM/DMARC configuration,
monitoring, and an operational pause or cancellation mechanism. Those concerns
matter, but implementing them here would obscure the small concurrency problem
the exercise is intended to evaluate.

The program does not claim exactly-once delivery. It demonstrates bounded
attempts and deterministic accounting inside one process. It also does not
load a customer file; the synthetic generator stands in for a lazy database
cursor or paginated source.

## 7. AI-assisted workflow

AI accelerated the initial UI exploration, repository inspection, test design,
implementation, review, and documentation. The conversation also demonstrates
a useful correction: the first process became too elaborate for the actual
hiring task, so I explicitly reduced it to one implementation file, one test
file, one README, one benchmark, and this short write-up.

The decisions I am submitting are the scope reduction, Bun and TypeScript
choice, shared-generator worker pool, deterministic mock behavior, retry rules,
metric definitions, and the decision to preserve rather than reframe the
earlier MVP. Automated tests and the measured benchmark provide evidence for
the final code, while the limitations section separates demonstration claims
from production requirements.

The complete ChatGPT and Codex conversation must be exported manually and
submitted without rewriting the prompts. `AI-CONVERSATION.md` records that
remaining action and the required redaction policy.
