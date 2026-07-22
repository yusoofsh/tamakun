import { useMemo, useState } from "react"
import { ArrowRight, BadgeCheck, CheckCircle2, Cpu, FlaskConical, Gauge, LockKeyhole, Mail, MoreHorizontal, PencilLine, ShieldCheck } from "lucide-react"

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
import type { DryRunResult } from "./worker/dry-run"

type ApiError = { code: string; message: string; fields?: Record<string, string> }

const initialSubject = "{{name}}, see your whole operation clearly"
const initialBody = `Hi {{name}},

Tamakun brings your customer connection, live operations, and data together in one clear system.

Explore AutoEngage, Madar, and Mulem — three focused tools for moving from signal to action with confidence.

→ See what Tamakun can unlock
tamakun.sa

This is a promotional sample for preview only. No email will be sent.`

function personalize(template: string) {
  return template.replaceAll("{{name}}", "Test Customer")
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

export default function App() {
  const [subject, setSubject] = useState(initialSubject)
  const [body, setBody] = useState(initialBody)
  const [result, setResult] = useState<DryRunResult | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)

  const previewSubject = useMemo(() => personalize(subject), [subject])
  const previewBody = useMemo(() => personalize(body), [body])

  async function handleDryRun() {
    setBusy(true)
    setError(null)
    setResult(null)

    try {
      const response = await fetch("/bulksendmail/api/dry-run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, body }),
      })
      const payload = (await response.json()) as DryRunResult | { ok: false; error: ApiError }
      if (!response.ok || "ok" in payload) {
        setError("error" in payload ? payload.error : { code: "UNKNOWN_ERROR", message: "The dry run failed." })
      } else {
        setResult(payload)
      }
    } catch {
      setError({ code: "NETWORK_ERROR", message: "Could not reach the dry-run Worker. Try again." })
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
              <p className="font-semibold tracking-tight">Bulk Send Mail</p>
              <p className="text-xs text-muted-foreground">Deterministic delivery rehearsal</p>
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
              Personalize a deterministic audience in one Worker invocation, then inspect measurable proof without storing a single recipient.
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
                  <Badge variant="secondary">Test Customer</Badge>
                </div>
              </CardHeader>
                <CardContent>
                  <div className="overflow-hidden rounded-xl border bg-muted/40">
                    <div className="flex items-center justify-between gap-3 border-b bg-background px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">T</div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">Tamakun <span className="font-normal text-muted-foreground">&lt;hello@tamakun.sa&gt;</span></p>
                          <p className="text-xs text-muted-foreground">to Test Customer</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        <span className="hidden sm:inline">Just now</span>
                        <MoreHorizontal aria-label="More message actions" className="size-4" />
                      </div>
                    </div>
                    <div className="bg-muted/20 p-3 sm:p-5">
                      <article aria-label="Email message" className="mx-auto max-w-[600px] overflow-hidden rounded-lg border bg-background shadow-sm">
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
                  </div>
                </CardContent>
                </Card>
              </section>
            </div>

            <section aria-labelledby="run-heading">
              <Card className="border-border/80 shadow-sm">
                <CardHeader>
                  <CardTitle id="run-heading">Run &amp; result</CardTitle>
                  <CardDescription>Process the complete synthetic audience and inspect the proof returned by the Worker.</CardDescription>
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
              <p className="mt-3 text-sm leading-6 text-muted-foreground">A complete dry run in three contained steps. The Worker proves the message without storing recipients or sending a campaign.</p>
            </div>
            <div className="mt-6 grid gap-3 md:grid-cols-3 md:gap-0">
              {[
                [PencilLine, "Compose", "Write a subject and body with the exact {{name}} token."],
                [Cpu, "Personalize", "The Worker streams one million deterministic recipients through the template."],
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
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Single-pass runtime</p>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-medium">
                  {['Validate', 'Generate index', 'Personalize', 'Hash record', 'Return proof'].map((label, index) => <span key={label} className="flex items-center gap-2"><span className="rounded-md border bg-background px-2.5 py-1.5">{index + 1}. {label}</span>{index < 4 && <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />}</span>)}
                </div>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">Each synthetic name and <code className="rounded bg-muted px-1 text-xs">example.invalid</code> address is derived from its index. The loop retains only counters, the rolling 32-bit FNV-1a hash, and samples at indexes 1, 500,000, and 1,000,000.</p>
              </article>
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Verification math</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">For every personalized record, the Worker encodes <code className="rounded bg-muted px-1 text-xs">index · name · email · subject · body</code>, then updates one deterministic hash:</p>
                <pre className="mt-3 overflow-x-auto rounded-lg border bg-background p-4 text-xs leading-6 text-foreground"><code>{"hash ^= byte\nhash = (hash × 0x01000193) mod 2³²"}</code></pre>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">The checksum changes when the content changes, making the response independently comparable without persisting the audience.</p>
              </article>
              <article className="min-w-0 rounded-xl border bg-muted/20 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Safety boundary</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">This release is rehearsal-only: no recipient list, campaign history, queue, or database is written. The “Send test” action remains disabled until an explicitly configured, binding-locked destination and operator authorization exist.</p>
              </article>
            </div>
          </section>
        </section>

        <footer className="flex flex-col gap-2 border-t pt-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Cloudflare Worker · no recipient storage · no bulk campaign sending</span>
          <span>tamakun.sa · bulksendmail</span>
        </footer>
      </div>
    </main>
  )
}
