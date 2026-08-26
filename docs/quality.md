# Product quality

V2 treats interface quality and current dependencies as release requirements rather than cleanup after implementation.

## Dependency policy

- Select current stable versions when V2 implementation begins; do not copy versions from the abandoned baseline without checking their current releases and migration notes.
- Commit the lockfile and keep the Cloudflare compatibility date, generated Worker types, and bindings aligned.
- Keep React, React Router, TanStack Query, TipTap, Tailwind, and useful Kumo primitives. Do not add a second UI kit, state machine, or global state library without a demonstrated need.
- Prefer URL state, TanStack Query state, and local component state over a global UI store.

## Interface review

For every implemented flow, select and apply the relevant current checklists from [Checklist Design](https://www.checklist.design/browse), including the actual components and states used rather than treating the site as one generic checklist.

At minimum, each shipped flow must verify:

- Loading, empty, success, validation, retryable failure, and destructive-confirmation states where applicable.
- Complete keyboard operation, visible focus, accessible names, status announcements, contrast, and non-color status cues.
- Comfortable touch targets and no loss of functionality at 360–430 px.
- Application chrome follows the system light or dark appearance without a separate theme preference; received HTML retains an isolated rendering surface rather than being recolored by the application.
- Conversation lists use compact rows rather than cards, with clear hierarchy for Correspondent, subject, snippet, time, receiving Address, Unread, Follow-up, and Attachment state; mobile may shorten the snippet but preserves identity and status.
- Clear pending and completion feedback for saving, sending, uploading, AI actions, and organization changes.
- No avoidable request waterfalls, unnecessary client bundles, global event duplication, or broad rerender subscriptions.

Reviews also apply the current Vercel Web Interface Guidelines and React performance guidance before release.

## First V2 cutover

V2 may replace the current production application only after local and automated verification proves this complete flow:

1. Receive a Message addressed to `hello@rodrigouroz.com` and place its Conversation in Inbox.
2. List and open the Conversation with safe HTML, Unread state, and any Attachments intact.
3. Compose, autosave, edit, and send a reply from the receiving Address.
4. Preserve standard threading headers and archive the Conversation after sending.
5. Receive a subsequent reply into the same Conversation and return it to Inbox.

Cloudflare Access must remain fail-closed throughout. Contextual AI, export UI, and further polish may ship after this cutover without changing the core model.
