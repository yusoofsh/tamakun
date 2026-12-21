import { bindings, defineConfig, exports, triggers } from "cf/config"

/**
 * Wrangler environments are selected through ctx.mode and the cf --mode flag.
 * @see https://developers.cloudflare.com/workers/wrangler/environments/
 *
 * `paid` is the standby Queue + Durable Object path
 * (`PROCESSING_MODE=cloudflare`); the default mode is the deployed
 * browser-worker path (`PROCESSING_MODE=browser`).
 */
export default defineConfig((ctx) => {
  switch (ctx.mode) {
    case "paid": {
      return {
        worker: {
          name: "tamakun",
          compatibilityDate: "2026-07-22",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker/index.ts",
          observability: {
            enabled: true,
            headSamplingRate: 1,
          },
          assets: {
            notFoundHandling: "none",
            runWorkerFirst: true,
          },
          domains: ["tamakun.yusoofsh.id"],
          triggers: [
            triggers.queue({
              maxBatchSize: 10,
              maxBatchTimeout: 1,
              name: "tamakun-batches",
            }),
          ],
          env: {
            BATCH_WORKERS: bindings.text("20"),
            PROCESSING_MODE: bindings.text("cloudflare"),
            BATCH_QUEUE: bindings.queue({
              name: "tamakun-batches",
            }),
            DRY_RUN_JOBS: bindings.durableObject({
              worker: "tamakun",
              exportName: "DryRunJob",
            }),
            ASSETS: bindings.assets(),
          },
          exports: {
            DryRunJob: exports.durableObject({
              storage: "sqlite",
            }),
          },
        },
      }
    }
    default: {
      return {
        worker: {
          name: "tamakun",
          compatibilityDate: "2026-07-22",
          compatibilityFlags: ["nodejs_compat"],
          entrypoint: "src/worker/index.ts",
          observability: {
            enabled: true,
            headSamplingRate: 1,
          },
          assets: {
            notFoundHandling: "none",
            runWorkerFirst: true,
          },
          domains: ["tamakun.yusoofsh.id"],
          env: {
            BATCH_WORKERS: bindings.text("20"),
            PROCESSING_MODE: bindings.text("browser"),
            ASSETS: bindings.assets(),
          },
        },
      }
    }
  }
})
