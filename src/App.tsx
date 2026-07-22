import { useMemo, useState } from "react"
import { ArrowRight, BadgeCheck, CheckCircle2, Cloud, Cpu, Database, FlaskConical, Gauge, GitBranch, Hash, LockKeyhole, Mail, Monitor, MoreHorizontal, PencilLine, Radio, ShieldCheck } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { aggregateBatchChecksum, createBatchRanges, type DryRunBatchResult, type DryRunResult } from "./worker/dry-run"

type ApiError = { code: string; message: string; fields?: Record<string, string> }
type JobProgress = { status: "queued" | "running" | "complete" | "failed"; totalBatches: number; completedBatches: number; processed: number; personalized: number; batchStates?: Record<number, "queued" | "running" | "complete" | "failed">; result?: DryRunResult; error?: ApiError }
type AsyncDryRunResponse = { jobId: string; mode?: "browser" | "cloudflare"; status: "queued"; totalBatches: number; batchSize: number; statusUrl: string; eventsUrl: string }

const initialSubject = "{{name}}, see your whole operation clearly"
const previewRecipientName = "Noura Al-Salem"
const initialBody = `Hi {{name}},

Tamakun brings your customer connection, live operations, and data together in one clear system.

Explore AutoEngage, Madar, and Mulem — three focused tools for moving from signal to action with confidence.

→ See what Tamakun can unlock
tamakun.sa

This is a promotional sample for preview only. No email will be sent.`

function personalize(template: string) {
  return template.replaceAll("{{name}}", previewRecipientName)
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

async function runBrowserDryRun(job: AsyncDryRunResponse, subject: string, body: string, onProgress: (progress: JobProgress) => void): Promise<DryRunResult> {
  if (typeof Worker === "undefined") throw { code: "BROWSER_WORKERS_UNAVAILABLE", message: "This browser does not support Web Workers." } satisfies ApiError
  const startedAt = Date.now()
  const ranges = createBatchRanges(job.totalBatches)
  const batchStates: Record<number, "queued" | "running" | "complete" | "failed"> = Object.fromEntries(ranges.map(({ batchIndex }) => [batchIndex, "queued"]))
  const results: DryRunBatchResult[] = []
  const update = () => onProgress({ status: results.length === ranges.length ? "complete" : "running", totalBatches: ranges.length, completedBatches: results.length, processed: results.reduce((sum, item) => sum + item.processed, 0), personalized: results.reduce((sum, item) => sum + item.personalized, 0), batchStates: { ...batchStates } })
  onProgress({ status: "queued", totalBatches: ranges.length, completedBatches: 0, processed: 0, personalized: 0, batchStates: { ...batchStates } })

  await Promise.all(ranges.map((range) => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL("./client/dry-run-worker.ts", import.meta.url), { type: "module" })
    batchStates[range.batchIndex] = "running"
    update()
    worker.onmessage = (event: MessageEvent<{ ok: true; result: DryRunBatchResult } | { ok: false; error: ApiError }>) => {
      worker.terminate()
      if (!event.data.ok) {
        batchStates[range.batchIndex] = "failed"
        reject(event.data.error)
        return
      }
      batchStates[range.batchIndex] = "complete"
      results.push(event.data.result)
      update()
      resolve()
    }
    worker.onerror = () => {
      worker.terminate()
      batchStates[range.batchIndex] = "failed"
      reject({ code: "BROWSER_WORKER_FAILED", message: "A browser batch worker failed." } satisfies ApiError)
    }
    worker.postMessage({ type: "run", input: { subject, body, ...range } })
  })))

  const samples = results.flatMap((item) => item.samples)
  const elapsedMs = Math.max(0, Date.now() - startedAt)
  const processed = results.reduce((sum, item) => sum + item.processed, 0)
  return { processed, personalized: results.reduce((sum, item) => sum + item.personalized, 0), elapsedMs, recipientsPerSecond: elapsedMs === 0 ? processed : Math.round((processed / elapsedMs) * 1_000), checksum: aggregateBatchChecksum(results), samples: [samples.find((sample) => sample.index === 1)!, samples.find((sample) => sample.index === 500_000)!, samples.find((sample) => sample.index === 1_000_000)!] }
}

async function pollJob(statusUrl: string, onProgress: (progress: JobProgress) => void): Promise<DryRunResult> {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const response = await fetch(statusUrl)
    const state = (await response.json()) as JobProgress | { ok: false; error: ApiError }
    if (!response.ok || "ok" in state) throw ("error" in state ? state.error : { code: "JOB_STATUS_ERROR", message: "Could not retrieve job progress." })
    onProgress(state)
    if (state.status === "complete" && state.result) return state.result
    if (state.status === "failed") throw state.error ?? { code: "JOB_FAILED", message: "The batch job failed." }
    await new Promise((resolve) => window.setTimeout(resolve, 500))
  }
  throw { code: "JOB_TIMEOUT", message: "The batch job did not finish within the expected time." } satisfies ApiError
}

function watchJob(job: AsyncDryRunResponse, onProgress: (progress: JobProgress) => void): Promise<DryRunResult> {
  if (typeof WebSocket === "undefined") return pollJob(job.statusUrl, onProgress)

  return new Promise((resolve, reject) => {
    let settled = false
    let fallbackTimer: number | undefined
    let socket: WebSocket | undefined
    const fallback = () => {
      if (settled) return
      socket?.close()
      void pollJob(job.statusUrl, onProgress).then(resolve, reject)
    }

    try {
      const eventsUrl = new URL(job.eventsUrl, window.location.href)
      eventsUrl.protocol = eventsUrl.protocol === "https:" ? "wss:" : "ws:"
      socket = new WebSocket(eventsUrl)
      fallbackTimer = window.setTimeout(fallback, 1_500)
      socket.onmessage = (event) => {
        const envelope = JSON.parse(String(event.data)) as { state?: JobProgress }
        if (!envelope.state) return
        onProgress(envelope.state)
        if (envelope.state.status === "complete" && envelope.state.result) {
          settled = true
          if (fallbackTimer) window.clearTimeout(fallbackTimer)
          socket?.close()
          resolve(envelope.state.result)
        } else if (envelope.state.status === "failed") {
          settled = true
          if (fallbackTimer) window.clearTimeout(fallbackTimer)
          reject(envelope.state.error ?? { code: "JOB_FAILED", message: "The batch job failed." })
        }
      }
      socket.onerror = fallback
    } catch {
      fallback()
    }
  })
}

export default function App() {
  const [subject, setSubject] = useState(initialSubject)
  const [body, setBody] = useState(initialBody)
  const [result, setResult] = useState<DryRunResult | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<JobProgress | null>(null)

  const previewSubject = useMemo(() => personalize(subject), [subject])
  const previewBody = useMemo(() => personalize(body), [body])

  async function handleDryRun() {
    setBusy(true)
    setError(null)
    setResult(null)
    setProgress(null)

    try {
      const response = await fetch("/bulksendmail/api/dry-run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, body }),
      })
      const payload = (await response.json()) as DryRunResult | AsyncDryRunResponse | { ok: false; error: ApiError }
      if (!response.ok || "ok" in payload) {
        setError("error" in payload ? payload.error : { code: "UNKNOWN_ERROR", message: "The dry run failed." })
      } else if ("jobId" in payload) {
        setProgress({ status: payload.status, totalBatches: payload.totalBatches, completedBatches: 0, processed: 0, personalized: 0, batchStates: Object.fromEntries(Array.from({ length: payload.totalBatches }, (_, index) => [index, "queued"])) })
        setResult(payload.mode === "browser" ? await runBrowserDryRun(payload, subject, body, setProgress) : await watchJob(payload, setProgress))
      } else {
        setResult(payload)
      }
    } catch (caught) {
      setError(caught && typeof caught === "object" && "code" in caught ? caught as ApiError : { code: "NETWORK_ERROR", message: "Could not reach the dry-run Worker. Try again." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Mail aria-hidden="true" className="size-5" />
            </div>
            <div>
              <p className="font-semibold tracking-tight">Tamakun</p>
              <p className="text-xs text-muted-foreground">Bulk send mail rehearsal</p>
            </div>
          </div>
          <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            Dry run only
          </Badge>
        </header>

        <section className="flex flex-1 flex-col gap-10 py-12">
          <div className="max-w-4xl">
            <p className="mb-4 text-sm font-medium text-muted-foreground">One million synthetic recipients. Zero sends.</p>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl lg:text-6xl">
              Prove your message before it leaves the building.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground">
              Personalize a deterministic audience across N isolated workers, then inspect measurable proof without storing a single recipient.
            </p>

            <div className="mt-8 grid max-w-3xl gap-3 sm:grid-cols-3">
              {[
                [FlaskConical, "Synthetic", "No real contacts"],
                [Gauge, "Measurable", "Checksum proof"],
                [LockKeyhole, "Contained", "No campaign history"],
              ].map(([Icon, title, description]) => (
                <div key={title as string} className="rounded-xl border bg-card/70 p-4">
                  <Icon aria-hidden="true" className="mb-3 size-4 text-muted-foreground" />
                  <p className="text-sm font-medium">{title as string}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{description as string}</p>
                </div>
              ))}
            </div>
          </div>

          <form className="flex flex-col gap-6" onSubmit={(event) => { event.preventDefault(); void handleDryRun() }}>
            <div className="grid gap-6 md:grid-cols-2">
              <section aria-labelledby="compose-heading">
                <Card className="h-full border-border/80 shadow-sm">
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle id="compose-heading">Compose</CardTitle>
                    <CardDescription className="mt-1">Use the exact <code className="rounded bg-muted px-1 py-0.5 text-xs">{'{{name}}'}</code> token for personalization.</CardDescription>
                  </div>
                  <Badge variant="outline" className="shrink-0">1,000,000 rows</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-5">
                  <FieldGroup>
                    <Field data-invalid={Boolean(error?.fields?.subject)}>
                      <FieldLabel htmlFor="subject">Subject</FieldLabel>
                      <Input id="subject" value={subject} maxLength={200} onChange={(value) => setSubject(typeof value === "string" ? value : value.currentTarget.value)} aria-invalid={Boolean(error?.fields?.subject)} />
                      {error?.fields?.subject ? <FieldError>{error.fields.subject}</FieldError> : <FieldDescription>1–200 characters</FieldDescription>}
                    </Field>
                    <Field data-invalid={Boolean(error?.fields?.body)}>
                      <FieldLabel htmlFor="body">Body</FieldLabel>
                      <Textarea id="body" value={body} maxLength={5_000} rows={6} onChange={(value) => setBody(typeof value === "string" ? value : value.currentTarget.value)} aria-invalid={Boolean(error?.fields?.body)} />
                      {error?.fields?.body ? <FieldError>{error.fields.body}</FieldError> : <FieldDescription>1–5,000 characters · must include {'{{name}}'}</FieldDescription>}
                    </Field>
                  </FieldGroup>
                </div>
              </CardContent>
                </Card>
              </section>

              <section aria-labelledby="preview-heading">
                <Card className="h-full overflow-hidden border-border/80 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle id="preview-heading">Preview</CardTitle>
                    <CardDescription>Rendered with a neutral example recipient.</CardDescription>
                  </div>
                  <Badge variant="secondary">{previewRecipientName}</Badge>
                </div>
              </CardHeader>
                <CardContent>
                  <div className="overflow-hidden rounded-xl border bg-muted/40">
                    <div className="flex items-center justify-between gap-3 border-b bg-background px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">T</div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">Tamakun <span className="font-normal text-muted-foreground">&lt;hello@tamakun.sa&gt;</span></p>
                          <p className="text-xs text-muted-foreground">to {previewRecipientName}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        <span className="hidden sm:inline">Just now</span>
                        <MoreHorizontal aria-label="More message actions" className="size-4" />
                      </div>
                    </div>
                    <article aria-label="Email message" className="bg-background">
                      <div className="px-5 pb-4 pt-5 sm:px-6">
                        <h3 className="text-base font-semibold leading-6">{previewSubject || "Your subject"}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">Tamakun · Promotional preview</p>
                      </div>
                      <Separator />
                      <div className="p-5 sm:p-6">
                        <img
                          src="/bulksendmail/tamakun-promo.png"
                          alt="Abstract Tamakun technology campaign visual"
                          className="mb-6 aspect-[16/9] w-full rounded-lg object-cover"
                        />
                        <p className="whitespace-pre-wrap text-sm leading-6 text-foreground/80">{previewBody || "Your message body"}</p>
                      </div>
                    </article>
                  </div>
                </CardContent>
                </Card>
              </section>
            </div>

            <section aria-labelledby="run-heading">
              <Card className="border-border/80 shadow-sm">
                <CardHeader>
                  <CardTitle id="run-heading">Run &amp; result</CardTitle>
                  <CardDescription>Split the rehearsal across N workers, watch each batch in realtime, and inspect the proof they produce.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <Button type="submit" size="lg" className="flex-1" isDisabled={busy}>
                      {busy ? <Spinner data-icon="inline-start" /> : <FlaskConical data-icon="inline-start" />}
                      {busy ? "Processing 1,000,000 recipients…" : "Run dry run"}
                      {!busy && <ArrowRight data-icon="inline-end" />}
                    </Button>
                    <Button type="button" variant="outline" size="lg" isDisabled aria-label="Email not configured">
                      <LockKeyhole data-icon="inline-start" />
                      Email not configured
                    </Button>
                  </div>

                  {error && !error.fields && (
                    <Alert variant="destructive" role="alert">
                      <AlertTitle>{error.code}</AlertTitle>
                      <AlertDescription>{error.message}</AlertDescription>
                    </Alert>
                  )}

                  {busy && progress && (
                    <div aria-live="polite" className="rounded-xl border bg-muted/20 p-4">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-medium">{progress.status === "queued" ? "Queued batch jobs" : "Processing batch jobs"}</span>
                        <span className="tabular-nums text-muted-foreground">{progress.completedBatches}/{progress.totalBatches} complete</span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5" aria-label="Individual worker batch progress">
                        {Array.from({ length: progress.totalBatches }, (_, batchIndex) => {
                          const status = progress.batchStates?.[batchIndex] ?? (batchIndex < progress.completedBatches ? "complete" : "queued")
                          const value = status === "complete" ? 100 : status === "running" ? 55 : 8
                          return <div key={batchIndex} className="rounded-md border bg-background/70 p-2" title={`Batch ${batchIndex + 1}: ${status}`}>
                            <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span>Worker {batchIndex + 1}</span><span className="capitalize">{status}</span></div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Worker ${batchIndex + 1} batch progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
                              <div className={`h-full rounded-full transition-[width] duration-300 ${status === "complete" ? "bg-primary" : status === "running" ? "bg-amber-500" : "bg-muted-foreground/30"}`} style={{ width: `${value}%` }} />
                            </div>
                          </div>
                        })}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">{formatNumber(progress.processed)} synthetic recipients personalized so far.</p>
                    </div>
                  )}

                  {result && (
                    <div aria-live="polite" className="flex flex-col gap-5 rounded-xl border border-primary/20 bg-primary/[0.03] p-5">
                      <div>
                        <div className="flex items-center gap-2">
                          <CheckCircle2 aria-hidden="true" className="size-5 text-primary" />
                          <h3 className="text-base font-semibold">Dry run complete</h3>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">Every synthetic recipient was personalized in this invocation.</p>
                      </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ["Processed", formatNumber(result.processed)],
                      ["Personalized", formatNumber(result.personalized)],
                      ["Elapsed", `${result.elapsedMs} ms`],
                      ["Rate", `${formatNumber(result.recipientsPerSecond)}/s`],
                    ].map(([label, value]) => <div key={label} className="rounded-lg border bg-background/80 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums">{value}</p></div>)}
                  </div>
                  <div className="rounded-lg border bg-background/80 p-3"><p className="text-xs text-muted-foreground">Verification checksum</p><code className="mt-1 block break-all text-xs font-medium">{result.checksum}</code></div>
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Samples</p>
                    {result.samples.map((sample) => <div key={sample.index} className="flex flex-col gap-1 rounded-lg border bg-background/80 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"><span className="font-medium">#{formatNumber(sample.index)} · {sample.name}</span><span className="text-muted-foreground">{sample.email}</span></div>)}
                  </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>
          </form>

          <section aria-labelledby="how-it-works-heading" className="border-t pt-10">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-muted-foreground">The rehearsal loop</p>
              <h2 id="how-it-works-heading" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">How it works</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">A complete dry run in three contained steps. N balanced workers personalize synthetic ranges while the coordinator—or your browser in free mode—aggregates live progress without storing recipients or sending a campaign.</p>
            </div>
            <div className="mt-6 grid gap-3 md:grid-cols-3 md:gap-0">
              {[
                [PencilLine, "Compose", "Write a subject and body with the exact {{name}} token."],
                [Cpu, "Personalize", "N isolated workers run balanced batches, locally for free mode or on Cloudflare for paid mode."],
                [BadgeCheck, "Verify", "Inspect metrics, checksum, and fixed samples from the same invocation."],
              ].map(([Icon, title, description], index) => (
                <div key={title as string} className="relative rounded-xl border bg-card p-5 md:rounded-none md:border-r-0 first:md:rounded-l-xl first:md:border-r-0 last:md:rounded-r-xl last:md:border-r">
                  {index > 0 && <ArrowRight aria-hidden="true" className="absolute -left-3 top-1/2 z-10 hidden size-6 -translate-y-1/2 rounded-full border bg-background p-1 text-muted-foreground md:block" />}
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon aria-hidden="true" className="size-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold">{title as string}</p>
                      <p className="text-xs text-muted-foreground">Step {index + 1}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-muted-foreground">{description as string}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Request contract</p>
                <pre className="mt-4 overflow-x-auto rounded-lg border bg-background p-4 text-xs leading-6 text-foreground"><code>{"POST /bulksendmail/api/dry-run\nContent-Type: application/json\n\n{ \"subject\": \"...\", \"body\": \"Hi {{name}}...\" }"}</code></pre>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">The Worker rejects malformed JSON and enforces a 1–200 character subject, a 1–5,000 character body, and the exact <code className="rounded bg-muted px-1 py-0.5 text-xs">{'{{name}}'}</code> placeholder before processing begins.</p>
              </article>
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Batch runtime</p>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-medium">
                  {['Validate', 'Enqueue N', 'Run batches', 'Stream status', 'Aggregate proof'].map((label, index) => <span key={label} className="flex items-center gap-2"><span className="rounded-md border bg-background px-2.5 py-1.5">{index + 1}. {label}</span>{index < 4 && <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />}</span>)}
                </div>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">Each job derives names and <code className="rounded bg-muted px-1 text-xs">example.invalid</code> addresses from its index. The coordinator retains only counters, batch digests, and samples at indexes 1, 500,000, and 1,000,000.</p>
              </article>
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Verification math</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">Each batch encodes <code className="rounded bg-muted px-1 text-xs">index · name · email · subject · body</code> into a deterministic FNV-1a digest. The coordinator folds the twenty ordered batch digests into the final proof:</p>
                <pre className="mt-3 overflow-x-auto rounded-lg border bg-background p-4 text-xs leading-6 text-foreground"><code>{"hash ^= byte\nhash = (hash × 0x01000193) mod 2³²"}</code></pre>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">The checksum changes when content changes, making asynchronous results independently comparable without persisting the audience.</p>
              </article>
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Safety boundary</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">The queue carries templates and index ranges, while the Durable Object stores only job progress and proof metadata. No recipient list, campaign history, or database is written. “Send test” remains disabled until an explicitly configured, binding-locked destination and operator authorization exist.</p>
              </article>
            </div>
            <figure aria-labelledby="architecture-diagram-heading" className="mt-4 overflow-hidden rounded-xl border bg-card">
              <div className="border-b bg-muted/20 p-5 sm:p-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Architecture</p>
                    <h3 id="architecture-diagram-heading" className="mt-2 text-lg font-semibold tracking-tight">One contract, two execution planes</h3>
                  </div>
                  <p className="max-w-md text-xs leading-5 text-muted-foreground">The request and proof format stay stable. Only the place where batches execute changes between free browser mode and later paid Cloudflare mode.</p>
                </div>
              </div>
              <div className="p-5 sm:p-6">
                <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch">
                  <div className="rounded-lg border bg-background p-4">
                    <div className="flex items-center gap-2"><Monitor aria-hidden="true" className="size-4 text-primary" /><p className="text-sm font-semibold">Compose</p></div>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">React form previews the message and sends only the template.</p>
                    <code className="mt-3 block break-all rounded bg-muted px-2 py-1.5 text-[11px]">subject + body + {'{{name}}'}</code>
                  </div>
                  <div className="flex items-center justify-center text-muted-foreground"><ArrowRight aria-hidden="true" className="hidden size-5 md:block" /><span className="text-xs md:hidden">↓</span></div>
                  <div className="rounded-lg border border-primary/30 bg-primary/[0.04] p-4">
                    <div className="flex items-center gap-2"><GitBranch aria-hidden="true" className="size-4 text-primary" /><p className="text-sm font-semibold">Validate &amp; split</p></div>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">The Worker validates limits and creates N deterministic index ranges.</p>
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] font-medium"><span className="rounded border bg-background px-2 py-1">1</span><span className="text-muted-foreground">…</span><span className="rounded border bg-background px-2 py-1">N</span></div>
                  </div>
                  <div className="flex items-center justify-center text-muted-foreground"><ArrowRight aria-hidden="true" className="hidden size-5 md:block" /><span className="text-xs md:hidden">↓</span></div>
                  <div className="rounded-lg border bg-background p-4">
                    <div className="flex items-center gap-2"><Hash aria-hidden="true" className="size-4 text-primary" /><p className="text-sm font-semibold">Proof</p></div>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">Batch digests fold into one checksum, with only three samples retained.</p>
                    <code className="mt-3 block rounded bg-muted px-2 py-1.5 text-[11px]">FNV-1a → checksum</code>
                  </div>
                </div>
                <div className="my-4 flex items-center gap-3" aria-hidden="true"><div className="h-px flex-1 bg-border" /><span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">execution plane</span><div className="h-px flex-1 bg-border" /></div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.04] p-4">
                    <div className="flex items-center gap-2"><Monitor aria-hidden="true" className="size-4 text-amber-700" /><p className="text-sm font-semibold">Free mode · browser workers</p></div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-medium"><span className="rounded border bg-background px-2 py-1">N module workers</span><ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" /><span className="rounded border bg-background px-2 py-1">local aggregator</span><Radio aria-hidden="true" className="ml-auto size-3.5 text-amber-700" /></div>
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">Synthetic ranges stay in the browser. Progress updates are posted back to the React thread; no recipient rows are uploaded.</p>
                  </div>
                  <div className="rounded-lg border border-sky-500/30 bg-sky-500/[0.04] p-4">
                    <div className="flex items-center gap-2"><Cloud aria-hidden="true" className="size-4 text-sky-700" /><p className="text-sm font-semibold">Paid mode · Cloudflare workers</p><span className="ml-auto rounded-full border border-sky-500/30 px-2 py-0.5 text-[10px] font-medium text-sky-800">standby</span></div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-medium"><span className="rounded border bg-background px-2 py-1">Queue</span><ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" /><span className="rounded border bg-background px-2 py-1">N consumers</span><ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" /><span className="rounded border bg-background px-2 py-1">Durable Object</span></div>
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">Standby in the free deployment, so Queue and Durable Object metrics remain 0. When billing is enabled, the same ranges run in separate Worker executions and the coordinator streams live state.</p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {[[Database, "No audience storage", "Only templates, counters, digests, and three samples cross the coordinator boundary."], [Radio, "Realtime feedback", "Each worker reports queued, running, or complete so the UI can show individual progress."], [LockKeyhole, "Dry-run boundary", "No campaign send occurs; Email Service stays disabled until separately approved and configured."]].map(([Icon, title, description]) => <div key={title as string} className="rounded-lg border bg-muted/20 p-4"><Icon aria-hidden="true" className="size-4 text-muted-foreground" /><p className="mt-3 text-sm font-medium">{title as string}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{description as string}</p></div>)}
                </div>
              </div>
              <figcaption className="border-t px-5 py-3 text-xs leading-5 text-muted-foreground sm:px-6">Diagram legend: amber is the no-billing browser path; blue is the future paid server path. Both produce the same deterministic proof contract.</figcaption>
            </figure>
          </section>
        </section>

        <footer className="flex flex-col gap-2 border-t pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Cloudflare Worker · no recipient storage · no bulk campaign sending</span>
          <span>tamakun.sa · dry-run</span>
        </footer>
      </div>
    </main>
  )
}
