# V2 implementation plan

V2 replaces the current application around the model in `CONTEXT.md` and the accepted ADRs. Work stays in the same repository, uses small verified commits, and may temporarily interrupt `hello@rodrigouroz.com` only during the production cutover.

## 0. Establish the rewrite baseline

- Work directly on `main` while V2 is the repository's only active development stream.
- Keep the dependency refresh, V2 context, ADRs, quality gate, parked product idea, and implementation in small verified commits.
- Record the old Worker bindings and production route before changing configuration.

**Verify:** clean branch, documentation links resolve, existing build and typecheck still pass.

**Status:** complete on 2026-08-26.

## 1. Build the Inbox state module

- Add a new SQLite-backed `InboxDO` class and migration tag; do not mutate the existing Durable Object classes.
- Store Addresses, Conversations, Messages, Drafts, lifecycle state, Follow-up state, custom Folders, settings, Message Source metadata, and Attachment metadata.
- Use native SQL and explicit schema migrations behind domain-level RPC methods. Keep SQL private to the module.
- Enforce invariants in the module: one Primary Address, no destructive folder deletion, Conversation-level state, and no content deletion when an Address is deactivated.
- Add idempotent message ingestion and deterministic duplicate handling.

**Verify:** Worker-runtime integration tests exercise the public `InboxDO` interface, migrations, invariants, pagination, and concurrent ingestion.

**Status:** complete on 2026-08-26.

## 2. Replace inbound delivery

- Buffer each incoming stream exactly once, preserve the MIME Message Source in R2, parse it, and store Attachments privately.
- Route by SMTP envelope recipient and accept only active Addresses; reject unknown or inactive recipients explicitly.
- Store one Message when several active Addresses received the same delivery.
- Join Conversations only through `Message-ID`, `In-Reply-To`, and `References`; never by subject.
- Reopen an archived Conversation when a new incoming Message arrives.
- Remove the automatic AI trigger from delivery.

**Verify:** tests cover envelope/header disagreement, retries, multiple recipients, missing threading headers, attachments, malformed or oversized mail, unknown Addresses, and R2/SQLite failure handling.

**Status:** complete on 2026-08-26. Failure recovery uses deterministic R2 keys and retries the whole delivery before any database record can reference missing content.

## 3. Replace the read experience

- Expose a small authenticated HTTP interface over `InboxDO` for listing and opening Conversations and derived Views.
- Replace mailbox-scoped routes and global Zustand state with URL state, TanStack Query, and local interaction state.
- Implement compact desktop navigation/list/reader and the sequential mobile flow.
- Render sanitized HTML in isolation, block Remote Content by default, and preserve inline Attachments.
- Implement Inbox, Archive, Sent, Drafts, Starred, Spam, Trash, Unread, and custom Folder behavior from the domain model.

**Verify:** component and browser tests cover loading, empty, error, keyboard, touch, light/dark, 360–430 px, desktop, and remote-image blocking states using the relevant Checklist Design checks.

## 4. Replace compose and sending

- Build one composer for new Messages, replies, reply-all, forwarding, normal Drafts, and Assisted Drafts.
- Autosave non-empty Drafts; Discard remains explicit.
- Select the receiving Address automatically for unambiguous replies and require a choice when several Addresses are eligible.
- Apply the Operator Writing Style only to AI generation and add the selected Address Signature in the composer.
- Support outgoing Attachments with preflight validation against current Cloudflare limits.
- Preserve outgoing Message Source content, emit correct threading headers, remove a sent Draft, and archive the Conversation after a successful send.
- Keep failed sends editable and retryable without creating duplicate sent Messages.

**Verify:** tests cover autosave, refresh recovery, signatures, multiple sender identities, attachment validation, rate limits, failed delivery, duplicate submission, headers, Sent View, and automatic archive.

## 5. Cut over `hello@`

- Run build, typecheck, Worker-runtime tests, and browser acceptance locally.
- Deploy V2 to the current protected Worker with Access still fail-closed.
- Send a real message to `hello@`, open it on desktop and mobile, reply with an Attachment, confirm delivery, and send a follow-up reply.
- Confirm the follow-up joins the original Conversation and returns it to Inbox.
- Verify the deployed version, hostname, Email Routing rule, Email Sending result, DO state, R2 objects, and logs independently.

**Gate:** all five steps in `docs/quality.md#first-v2-cutover` pass in production.

## 6. Add contextual assistance

- Implement Prepare Reply, Improve Draft, and conditional Summarize as context-bounded calls with no tools for unrelated mail.
- Keep failures isolated and leave the current Draft unchanged until the Operator applies a suggestion.
- Add one secondary `InboxChatAgent` with a single temporary Chat Session and read-only Inbox tools.
- Represent organization changes as Proposed Actions requiring confirmation; never expose send or permanent delete as agent tools.
- Keep model selection out of product settings and pin current supported models in deployment configuration.

**Verify:** tests prove context isolation, approval gates, New Chat deletion, failure behavior, streaming recovery, and the absence of send/delete capabilities.

## 7. Complete portability and secondary workflows

- Add Conversation and full-Inbox export from preserved Message Sources and Attachments.
- Add Address management, signatures, safe custom Folder management, recipient suggestions from Correspondents, manual Spam correction, permanent Trash deletion, and global Conversation search.
- Apply the remaining responsive, accessibility, performance, and Checklist Design gates.

**Verify:** exported content opens outside the application; destructive flows require confirmation; search returns one Conversation per match; no feature is desktop-only.

## 8. Remove V1

- Delete the old MailboxDO, automatic drafting path, MCP server and panel, mailbox switching, Zustand store, Drizzle, obsolete routes, superseded UI, unused dependencies, migrations that no new deployment needs, and dead tests.
- Keep only reusable transport, sanitization, styling, and utilities that V2 actually imports.
- Update README and deployment configuration to describe the product that exists.

**Verify:** clean install, dependency audit, typecheck, build, full tests, unused-code scan, production smoke test, and a final diff audit for accidental compatibility layers or dead abstractions.
