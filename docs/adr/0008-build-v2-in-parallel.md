---
status: superseded by ADR-0015
---

# Build V2 in parallel

The current application has no production mail that must be preserved, while the agreed model replaces its mailbox-per-address storage, message-level folder state, agent-first interface, and automatic drafting. V2 will therefore be rebuilt coherently in the same repository with new Durable Object classes and isolated storage, reusing proven Cloudflare transport, authentication, sanitization, and presentation code where it fits; the current Worker remains live until V2 passes end-to-end receiving, sending, threading, attachment, and mobile acceptance, after which obsolete code and storage can be removed without a data migration.
