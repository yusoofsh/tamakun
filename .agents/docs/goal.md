# Project goal

Preserve the deployed dry-run web MVP at `/bulksendmail/` as the exploratory product interpretation created before the hiring-task scope was clarified.

The focused submission is a small Bun and TypeScript CLI in `cli/`. It lazily generates up to one million synthetic `example.invalid` recipients, personalizes one promotional message, and exercises a bounded worker pool against a deterministic asynchronous mock provider. It demonstrates bounded memory and concurrency, transient-only retries, permanent-failure handling, basic metrics, and explicit dry-run safety. It never sends real email.

Production email delivery, provider integration, databases, message brokers, distributed workers, authentication, tracking, and further campaign UI work are non-goals for this submission.
