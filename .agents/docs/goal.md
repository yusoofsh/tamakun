# MVP goal

Provide a calm, accessible dry-run composer that demonstrates one-million-recipient personalization with measurable proof and no campaign delivery. The asynchronous release uses a queue for twenty batch jobs and a Durable Object for transient job progress/proof metadata, but never stores recipient rows, recipient uploads, campaign history, or promotional messages. Authentication and promotional sending remain out of scope.
