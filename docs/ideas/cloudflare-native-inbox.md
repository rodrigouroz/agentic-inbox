# Cloudflare-native inbox

**Status:** Parked idea

## Hypothesis

Someone who owns a domain on Cloudflare should be able to deploy a private web inbox in their own Cloudflare account, without operating an IMAP server or subscribing to a per-seat mail provider.

## Intended scope

- One independently deployed inbox per Cloudflare account.
- Custom-domain receiving through Email Routing.
- Manual sending and replies through Email Sending.
- Private web access protected by Cloudflare Access.
- Durable Objects for mailbox state and R2 for attachments.
- AI as an optional assistant, never required for normal email use and never allowed to send without confirmation.

## Product promise

Choose a domain and address, deploy, authenticate, and successfully send and receive a test email without editing application code.

## Known constraints

- The domain must use Cloudflare DNS.
- Sending to arbitrary recipients requires Workers Paid.
- The current application has one shared Access trust boundary for every mailbox in a deployment.
- The product should remain a small personal or tiny-team inbox, not expand into a general-purpose mail server.

## Resume when

The current product is reliable enough to test onboarding from a clean Cloudflare account, or real usage demonstrates demand beyond a single personal mailbox.
