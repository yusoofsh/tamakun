#!/usr/bin/env bun

export type CampaignOptions = {
  recipients: number
  concurrency: number
  latencyMs: number
  failureRate: number
  maxRetries: number
  dryRun: true
}

export type EmailMessage = {
  recipientId: number
  to: string
  subject: string
  body: string
}

export type ProviderResult =
  | { status: "accepted"; messageId: string }
  | { status: "transient-failure" }
  | { status: "permanent-failure" }

export interface EmailProvider {
  send(message: EmailMessage, attempt: number): Promise<ProviderResult>
}

export type CampaignMetrics = {
  configured: number
  processed: number
  sent: number
  failed: number
  permanentFailures: number
  retryExhausted: number
  attempts: number
  retries: number
  elapsedMs: number
  throughputPerSecond: number
  maxActiveSends: number
}

const DEFAULTS: CampaignOptions = {
  recipients: 1_000_000,
  concurrency: 100,
  latencyMs: 0,
  failureRate: 0,
  maxRetries: 2,
  dryRun: true,
}

export const HELP = `Usage: bun run index.ts --dry-run [options]

Simulate a personalized bulk email campaign. No real email is sent.

Options:
  --recipients <0..1000000>  Synthetic recipients (default: 1000000)
  --concurrency <1..1000>    Maximum active sends (default: 100)
  --latency-ms <0..60000>    Mock provider latency per attempt (default: 0)
  --failure-rate <0..1>      Deterministic mock failure rate (default: 0)
  --max-retries <0..10>      Retries after the first attempt (default: 2)
  --dry-run                  Required safety flag
  --help                     Show this help

Exit codes: 0 = simulation completed, 2 = invalid arguments, 1 = internal error.`

class UsageError extends Error {}

function integer(raw: string, flag: string, minimum: number, maximum: number): number {
  if (!/^(0|[1-9]\d*)$/.test(raw)) throw new UsageError(`${flag} must be a decimal integer.`)
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new UsageError(`${flag} must be between ${minimum} and ${maximum}.`)
  }
  return value
}

function rate(raw: string): number {
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(raw)) {
    throw new UsageError("--failure-rate must be a decimal number between 0 and 1.")
  }
  return Number(raw)
}

/** Parse the deliberately small CLI surface and fail closed without --dry-run. */
export function parseArgs(args: readonly string[]): CampaignOptions {
  const options = { ...DEFAULTS }
  const seen = new Set<string>()
  let dryRun = false

  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index]
    if (!flag) continue
    if (seen.has(flag)) throw new UsageError(`Duplicate option: ${flag}`)
    seen.add(flag)

    if (flag === "--dry-run") {
      dryRun = true
      continue
    }

    const raw = args[index + 1]
    if (!raw || raw.startsWith("--")) throw new UsageError(`Missing value for ${flag}`)

    switch (flag) {
      case "--recipients":
        options.recipients = integer(raw, flag, 0, 1_000_000)
        break
      case "--concurrency":
        options.concurrency = integer(raw, flag, 1, 1_000)
        break
      case "--latency-ms":
        options.latencyMs = integer(raw, flag, 0, 60_000)
        break
      case "--failure-rate":
        options.failureRate = rate(raw)
        break
      case "--max-retries":
        options.maxRetries = integer(raw, flag, 0, 10)
        break
      default:
        throw new UsageError(`Unknown option: ${flag}`)
    }
    index += 1
  }

  if (!dryRun) throw new UsageError("--dry-run is required; this program never sends real email.")
  return { ...options, dryRun: true }
}

/** Generate one safe recipient at a time; no recipient list is materialized. */
function* recipients(count: number): Generator<number> {
  for (let id = 1; id <= count; id += 1) yield id
}

/** Build the only per-recipient message retained by a worker. */
export function buildMessage(recipientId: number): EmailMessage {
  const name = `Customer ${recipientId}`
  return {
    recipientId,
    to: `customer-${recipientId}@example.invalid`,
    subject: `${name}, see your whole operation clearly`,
    body: `Hello ${name},\n\nTamakun brings your customer connection, live operations, and data together in one clear system.`,
  }
}

function deterministicFraction(recipientId: number, attempt: number, salt: number): number {
  let value = (recipientId ^ Math.imul(attempt + salt, 0x9e3779b1)) >>> 0
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d) >>> 0
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b) >>> 0
  return ((value ^ (value >>> 16)) >>> 0) / 0x1_0000_0000
}

/** A deterministic asynchronous provider. It performs no network or email I/O. */
export function createMockProvider(options: CampaignOptions): EmailProvider {
  return {
    async send(message, attempt) {
      if (options.latencyMs > 0) await Bun.sleep(options.latencyMs)

      const failed = deterministicFraction(message.recipientId, attempt, 17) < options.failureRate
      if (!failed) return { status: "accepted", messageId: `mock-${message.recipientId}-${attempt}` }

      const permanent = deterministicFraction(message.recipientId, 0, 53) < 0.25
      return permanent ? { status: "permanent-failure" } : { status: "transient-failure" }
    },
  }
}

/**
 * Run a bounded worker pool. Each worker pulls its next recipient only after its
 * previous provider call finishes, which bounds promises and messages by
 * `concurrency` rather than by recipient count.
 */
export async function runCampaign(
  options: CampaignOptions,
  provider: EmailProvider = createMockProvider(options)
): Promise<CampaignMetrics> {
  const startedAt = performance.now()
  const iterator = recipients(options.recipients)
  const metrics = {
    configured: options.recipients,
    processed: 0,
    sent: 0,
    failed: 0,
    permanentFailures: 0,
    retryExhausted: 0,
    attempts: 0,
    retries: 0,
    maxActiveSends: 0,
  }
  let activeSends = 0

  async function worker(): Promise<void> {
    while (true) {
      const next = iterator.next()
      if (next.done) return
      const message = buildMessage(next.value)

      for (let attempt = 1; ; attempt += 1) {
        metrics.attempts += 1
        activeSends += 1
        metrics.maxActiveSends = Math.max(metrics.maxActiveSends, activeSends)

        let result: ProviderResult
        try {
          result = await provider.send(message, attempt)
        } finally {
          activeSends -= 1
        }

        if (result.status === "accepted") {
          metrics.sent += 1
          break
        }
        if (result.status === "permanent-failure") {
          metrics.failed += 1
          metrics.permanentFailures += 1
          break
        }
        if (attempt > options.maxRetries) {
          metrics.failed += 1
          metrics.retryExhausted += 1
          break
        }
        metrics.retries += 1
      }
      metrics.processed += 1
    }
  }

  const workerCount = Math.min(options.concurrency, options.recipients)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  const elapsedMs = Math.max(0, performance.now() - startedAt)
  return {
    ...metrics,
    elapsedMs,
    throughputPerSecond: elapsedMs === 0 || metrics.processed === 0
      ? 0
      : Math.round((metrics.processed / elapsedMs) * 1_000),
  }
}

function printMetrics(metrics: CampaignMetrics, write: (line: string) => void): void {
  write("Simulation only — no real email was sent.")
  write(`Processed: ${metrics.processed.toLocaleString("en-US")}`)
  write(`Sent by mock provider: ${metrics.sent.toLocaleString("en-US")}`)
  write(`Failed: ${metrics.failed.toLocaleString("en-US")} (${metrics.permanentFailures} permanent, ${metrics.retryExhausted} retry-exhausted)`)
  write(`Attempts: ${metrics.attempts.toLocaleString("en-US")} (${metrics.retries.toLocaleString("en-US")} retries)`)
  write(`Elapsed: ${metrics.elapsedMs.toFixed(1)} ms`)
  write(`Throughput: ${metrics.throughputPerSecond.toLocaleString("en-US")} recipients/s`)
  write(`Maximum active sends: ${metrics.maxActiveSends}`)
}

export async function runCli(
  args: readonly string[],
  write = console.log,
  writeError = console.error
): Promise<number> {
  if (args.includes("--help")) {
    write(HELP)
    return 0
  }

  try {
    const options = parseArgs(args)
    printMetrics(await runCampaign(options), write)
    return 0
  } catch (error) {
    if (error instanceof UsageError) {
      writeError(`${error.message}\nRun with --help for usage.`)
      return 2
    }
    writeError("Simulation failed because of an unexpected internal error.")
    return 1
  }
}

if (import.meta.main) process.exitCode = await runCli(Bun.argv.slice(2))
