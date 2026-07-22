export const RECIPIENT_COUNT = 1_000_000
export const BATCH_SIZE = 50_000
export const BATCH_COUNT = RECIPIENT_COUNT / BATCH_SIZE
export const DEFAULT_BATCH_WORKERS = BATCH_COUNT
export const MAX_BATCH_WORKERS = 100

export type DryRunInput = {
  subject: string
  body: string
}

export type DryRunSample = {
  index: number
  name: string
  email: string
  subject: string
  body: string
}

export type DryRunResult = {
  processed: number
  personalized: number
  elapsedMs: number
  recipientsPerSecond: number
  checksum: string
  samples: [DryRunSample, DryRunSample, DryRunSample]
}

export type DryRunBatchInput = DryRunInput & { batchIndex: number; start: number; end: number }

export type DryRunBatchResult = {
  batchIndex: number
  start: number
  end: number
  processed: number
  personalized: number
  checksum: string
  samples: DryRunSample[]
}

export function aggregateBatchChecksum(batchResults: Array<Pick<DryRunBatchResult, "batchIndex" | "start" | "end" | "checksum">>): string {
  const encoder = new TextEncoder()
  let hash = 0x811c9dc5
  for (const batch of [...batchResults].sort((a, b) => a.batchIndex - b.batchIndex)) {
    const record = `${batch.batchIndex}\n${batch.start}\n${batch.end}\n${batch.checksum}\n`
    hash = updateFnv1a(hash, encoder.encode(record))
  }
  return `fnv1a32-batches-${hash.toString(16).padStart(8, "0")}`
}

export function resolveBatchWorkers(value: unknown): number {
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : DEFAULT_BATCH_WORKERS
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_BATCH_WORKERS ? parsed : DEFAULT_BATCH_WORKERS
}

export function createBatchRanges(workerCount: number): Array<{ batchIndex: number; start: number; end: number }> {
  const count = resolveBatchWorkers(String(workerCount))
  return Array.from({ length: count }, (_, batchIndex) => ({
    batchIndex,
    start: Math.floor((batchIndex * RECIPIENT_COUNT) / count) + 1,
    end: Math.floor(((batchIndex + 1) * RECIPIENT_COUNT) / count),
  }))
}

type ValidationResult =
  | { ok: true }
  | { ok: false; fields: Record<string, string> }

export function validateDryRunInput(input: unknown): ValidationResult {
  if (!input || typeof input !== "object") {
    return { ok: false, fields: { body: "Request body must be a JSON object." } }
  }

  const value = input as Partial<DryRunInput>
  const fields: Record<string, string> = {}

  if (typeof value.subject !== "string" || value.subject.length < 1 || value.subject.length > 200) {
    fields.subject = "Subject must be between 1 and 200 characters."
  }

  if (typeof value.body !== "string" || value.body.length < 1 || value.body.length > 5_000) {
    fields.body = "Body must be between 1 and 5,000 characters."
  } else if (!value.body.includes("{{name}}")) {
    fields.body = "Body must contain the exact {{name}} placeholder."
  }

  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true }
}

function replaceName(template: string, name: string): string {
  return template.replaceAll("{{name}}", name)
}

function customerName(index: number): string {
  return `Customer ${String(index).padStart(6, "0")}`
}

function customerEmail(index: number): string {
  return `customer-${String(index).padStart(6, "0")}@example.invalid`
}

function updateFnv1a(hash: number, bytes: Uint8Array): number {
  let next = hash >>> 0
  for (const byte of bytes) {
    next ^= byte
    next = Math.imul(next, 0x01000193) >>> 0
  }
  return next
}

export function runDryRun(input: DryRunInput): DryRunResult {
  const startedAt = Date.now()
  const encoder = new TextEncoder()
  let checksum = 0x811c9dc5
  let personalized = 0
  let first: DryRunSample | undefined
  let middle: DryRunSample | undefined
  let last: DryRunSample | undefined

  for (let index = 1; index <= RECIPIENT_COUNT; index += 1) {
    const name = customerName(index)
    const email = customerEmail(index)
    const personalizedSubject = replaceName(input.subject, name)
    const personalizedBody = replaceName(input.body, name)
    const record = `${index}\n${name}\n${email}\n${personalizedSubject}\n${personalizedBody}\n`

    checksum = updateFnv1a(checksum, encoder.encode(record))
    personalized += 1

    if (index === 1 || index === 500_000 || index === RECIPIENT_COUNT) {
      const sample = { index, name, email, subject: personalizedSubject, body: personalizedBody }
      if (index === 1) first = sample
      else if (index === 500_000) middle = sample
      else last = sample
    }
  }

  const elapsedMs = Math.max(0, Date.now() - startedAt)
  return {
    processed: RECIPIENT_COUNT,
    personalized,
    elapsedMs,
    recipientsPerSecond: elapsedMs === 0 ? RECIPIENT_COUNT : Math.round((RECIPIENT_COUNT / elapsedMs) * 1_000),
    checksum: `fnv1a32-${checksum.toString(16).padStart(8, "0")}`,
    samples: [first!, middle!, last!],
  }
}

export function runDryRunBatch(input: DryRunBatchInput): DryRunBatchResult {
  const encoder = new TextEncoder()
  let checksum = 0x811c9dc5
  let personalized = 0
  const samples: DryRunSample[] = []

  for (let index = input.start; index <= input.end; index += 1) {
    const name = customerName(index)
    const email = customerEmail(index)
    const personalizedSubject = replaceName(input.subject, name)
    const personalizedBody = replaceName(input.body, name)
    const record = `${index}\n${name}\n${email}\n${personalizedSubject}\n${personalizedBody}\n`

    checksum = updateFnv1a(checksum, encoder.encode(record))
    personalized += 1

    if (index === 1 || index === 500_000 || index === RECIPIENT_COUNT) {
      samples.push({ index, name, email, subject: personalizedSubject, body: personalizedBody })
    }
  }

  return {
    batchIndex: input.batchIndex,
    start: input.start,
    end: input.end,
    processed: input.end - input.start + 1,
    personalized,
    checksum: `fnv1a32-${checksum.toString(16).padStart(8, "0")}`,
    samples,
  }
}
