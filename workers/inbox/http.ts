import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../types";
import { INBOX_OBJECT_NAME } from "./receive";
import { sendMessage } from "./send";

export interface OperatorVariables {
	operatorAuthenticated: boolean;
}

type InboxApiContext = { Bindings: Env; Variables: OperatorVariables };
const inboxApi = new Hono<InboxApiContext>();

const AddressBody = z.object({
	email: z.string().email(),
	displayName: z.string().trim().max(120).optional(),
	signature: z.string().max(10_000).optional(),
	makePrimary: z.boolean().optional(),
});
const ConversationState = z.enum(["inbox", "archive", "spam", "trash"]);
const StateBody = z.object({ state: ConversationState });
const FollowUpBody = z.object({ followUp: z.boolean() });
const ReadBody = z.object({ read: z.boolean().default(true) });
const DraftBody = z.object({
	id: z.string().uuid().optional(),
	conversationId: z.string().uuid().optional(),
	fromAddress: z.string().email(),
	to: z.array(z.string().email()).max(50).optional(),
	cc: z.array(z.string().email()).max(50).optional(),
	bcc: z.array(z.string().email()).max(50).optional(),
	subject: z.string().max(998).optional(),
	textBody: z.string().max(2_000_000).optional(),
	htmlBody: z.string().max(2_000_000).optional(),
});
const BulkBody = z.discriminatedUnion("action", [
	z.object({ action: z.literal("state"), ids: z.array(z.string().uuid()).min(1).max(100), state: ConversationState }),
	z.object({ action: z.literal("read"), ids: z.array(z.string().uuid()).min(1).max(100), read: z.boolean() }),
	z.object({ action: z.literal("delete"), ids: z.array(z.string().uuid()).min(1).max(50) }),
]);
const PushSubscriptionBody = z.object({
	endpoint: z.string().url().max(4_096).refine(
		(value) => new URL(value).protocol === "https:",
		"Push endpoint must use HTTPS",
	),
	expirationTime: z.number().nonnegative().nullable(),
	keys: z.object({
		p256dh: z.string().min(1).max(512),
		auth: z.string().min(1).max(512),
	}),
});
const PushUnsubscribeBody = z.object({
	endpoint: z.string().url().max(4_096),
});
const EmailList = z.array(z.string().email()).max(50);
const SendBody = z.object({
	conversationId: z.string().uuid().optional(),
	from: z.string().email(),
	to: EmailList.min(1),
	cc: EmailList.optional(),
	bcc: EmailList.optional(),
	subject: z.string().trim().min(1).max(998),
	textBody: z.string().max(2_000_000),
	htmlBody: z.string().max(2_000_000).optional(),
	attachments: z.array(z.object({
		filename: z.string().trim().min(1).max(255),
		mimeType: z.string().trim().min(1).max(255),
		content: z.string().min(1),
	})).max(20).optional(),
});

function stub(env: Env) {
	return env.INBOX.getByName(INBOX_OBJECT_NAME);
}

function isPushConfigured(env: Env): boolean {
	return Boolean(
		env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT,
	);
}

async function ensureConfiguredAddresses(env: Env) {
	const inbox = stub(env);
	const existing = new Set((await inbox.listAddresses()).map((address) => address.email));
	for (const email of (env.EMAIL_ADDRESSES ?? []) as string[]) {
		const normalized = email.trim().toLowerCase();
		if (!existing.has(normalized)) {
			await inbox.saveAddress({
				email: normalized,
				displayName: normalized === "hello@rodrigouroz.com" ? "Rodrigo Uroz" : normalized.split("@")[0],
			});
		}
	}
}

inboxApi.use("*", async (c, next) => {
	if (c.get("operatorAuthenticated") !== true) {
		return c.json({ error: "Authentication required" }, 403);
	}
	return next();
});

inboxApi.get("/config", (c) =>
	c.json({ configuredAddresses: c.env.EMAIL_ADDRESSES ?? [] }),
);

inboxApi.get("/push/config", (c) =>
	c.json({
		configured: isPushConfigured(c.env),
		publicKey: isPushConfigured(c.env)
			? (c.env.VAPID_PUBLIC_KEY ?? null)
			: null,
	}),
);

inboxApi.post("/push/subscriptions", async (c) => {
	if (!isPushConfigured(c.env)) {
		return c.json({ error: "Push notifications are not configured" }, 503);
	}
	const subscription = PushSubscriptionBody.parse(await c.req.json());
	await stub(c.env).savePushSubscription(subscription);
	return c.json({ subscribed: true }, 201);
});

inboxApi.post("/push/unsubscribe", async (c) => {
	const { endpoint } = PushUnsubscribeBody.parse(await c.req.json());
	const removed = await stub(c.env).deletePushSubscription(endpoint);
	return c.json({ subscribed: false, removed });
});

inboxApi.get("/addresses", async (c) => {
	await ensureConfiguredAddresses(c.env);
	return c.json(await stub(c.env).listAddresses());
});

inboxApi.post("/addresses", async (c) => {
	const input = AddressBody.parse(await c.req.json());
	return c.json(await stub(c.env).saveAddress(input), 201);
});

inboxApi.put("/addresses/:email", async (c) => {
	const email = z.string().email().parse(decodeURIComponent(c.req.param("email")));
	const input = AddressBody.omit({ email: true }).parse(await c.req.json());
	return c.json(await stub(c.env).saveAddress({ email, ...input }));
});

inboxApi.delete("/addresses/:email", async (c) => {
	const email = z.string().email().parse(decodeURIComponent(c.req.param("email")));
	try {
		return c.json(await stub(c.env).deactivateAddress(email));
	} catch (error) {
		return c.json({ error: error instanceof Error ? error.message : "Could not deactivate address" }, 409);
	}
});

inboxApi.get("/navigation", async (c) =>
	c.json(await stub(c.env).getNavigationCounts()),
);

inboxApi.post("/send", async (c) => {
	const input = SendBody.parse(await c.req.json());
	return c.json(await sendMessage(input, c.env), 201);
});

inboxApi.get("/conversations", async (c) => {
	const state = ConversationState.optional().safeParse(c.req.query("state"));
	if (!state.success) return c.json({ error: "Invalid conversation state" }, 400);
	const followUp = c.req.query("followUp");
	const sent = c.req.query("sent");
	const unread = c.req.query("unread");
	const folderId = c.req.query("folderId");
	const limit = Number(c.req.query("limit") ?? 50);
	const offset = Number(c.req.query("offset") ?? 0);
	return c.json(
		await stub(c.env).findConversations({
			...(state.data ? { state: state.data } : {}),
			...(followUp === "true" || followUp === "false" ? { followUp: followUp === "true" } : {}),
			...(sent === "true" ? { hasOutgoing: true } : {}),
			...(unread === "true" || unread === "false" ? { unread: unread === "true" } : {}),
			...(folderId === "none"
				? { folderId: null }
				: folderId
					? { folderId }
					: {}),
			...(c.req.query("query") ? { query: c.req.query("query") } : {}),
			...(c.req.query("from") ? { from: c.req.query("from") } : {}),
			...(c.req.query("to") ? { to: c.req.query("to") } : {}),
			...(c.req.query("subject") ? { subject: c.req.query("subject") } : {}),
			...(c.req.query("hasAttachment") === "true" ? { hasAttachment: true } : {}),
			...(c.req.query("dateStart") ? { dateStart: c.req.query("dateStart") } : {}),
			...(c.req.query("dateEnd") ? { dateEnd: c.req.query("dateEnd") } : {}),
			limit: Number.isFinite(limit) ? limit : 50,
			offset: Number.isFinite(offset) ? offset : 0,
		}),
	);
});

inboxApi.post("/conversations/bulk", async (c) => {
	const input = BulkBody.parse(await c.req.json());
	const inbox = stub(c.env);
	if (input.action === "state") {
		return c.json({ updated: await inbox.setConversationsState(input.ids, input.state) });
	}
	if (input.action === "read") {
		return c.json({ updated: await inbox.markConversationsRead(input.ids, input.read) });
	}
	let deleted = 0;
	for (const id of input.ids) {
		try {
			const result = await inbox.deleteConversationPermanently(id);
			if (result.storageKeys.length > 0) await c.env.BUCKET.delete(result.storageKeys);
			if (result.deleted) deleted += 1;
		} catch (error) {
			return c.json({ error: error instanceof Error ? error.message : "Could not delete conversation" }, 409);
		}
	}
	return c.json({ deleted });
});

inboxApi.get("/conversations/:id", async (c) => {
	const conversation = await stub(c.env).getConversation(c.req.param("id"));
	return conversation
		? c.json(conversation)
		: c.json({ error: "Conversation not found" }, 404);
});

inboxApi.post("/conversations/:id/read", async (c) => {
	const { read } = ReadBody.parse(await c.req.json().catch(() => ({})));
	const updated = await stub(c.env).markConversationRead(c.req.param("id"), read);
	return updated ? c.json({ read }) : c.json({ error: "Conversation not found" }, 404);
});

inboxApi.post("/conversations/:id/state", async (c) => {
	const { state } = StateBody.parse(await c.req.json());
	const updated = await stub(c.env).setConversationState(c.req.param("id"), state);
	return updated ? c.json({ state }) : c.json({ error: "Conversation not found" }, 404);
});

inboxApi.post("/conversations/:id/follow-up", async (c) => {
	const { followUp } = FollowUpBody.parse(await c.req.json());
	const updated = await stub(c.env).setFollowUp(c.req.param("id"), followUp);
	return updated ? c.json({ followUp }) : c.json({ error: "Conversation not found" }, 404);
});

inboxApi.delete("/conversations/:id", async (c) => {
	try {
		const result = await stub(c.env).deleteConversationPermanently(c.req.param("id"));
		if (!result.deleted) return c.json({ error: "Conversation not found" }, 404);
		if (result.storageKeys.length > 0) await c.env.BUCKET.delete(result.storageKeys);
		return c.body(null, 204);
	} catch (error) {
		return c.json({ error: error instanceof Error ? error.message : "Could not delete conversation" }, 409);
	}
});

inboxApi.get("/drafts", async (c) => {
	const limit = Number(c.req.query("limit") ?? 100);
	const offset = Number(c.req.query("offset") ?? 0);
	return c.json(await stub(c.env).listDrafts(
		Number.isFinite(limit) ? limit : 100,
		Number.isFinite(offset) ? offset : 0,
	));
});

inboxApi.post("/drafts", async (c) => {
	const input = DraftBody.parse(await c.req.json());
	return c.json(await stub(c.env).saveDraft(input), 201);
});

inboxApi.get("/drafts/:id", async (c) => {
	const draft = await stub(c.env).getDraft(c.req.param("id"));
	return draft ? c.json(draft) : c.json({ error: "Draft not found" }, 404);
});

inboxApi.delete("/drafts/:id", async (c) => {
	const deleted = await stub(c.env).deleteDraft(c.req.param("id"));
	return deleted ? c.body(null, 204) : c.json({ error: "Draft not found" }, 404);
});

inboxApi.get("/correspondents", async (c) =>
	c.json(await stub(c.env).listCorrespondents(100)),
);

inboxApi.get("/folders", async (c) => c.json(await stub(c.env).listFolders()));

inboxApi.get("/attachments/:id", async (c) => {
	const attachment = await stub(c.env).getAttachment(c.req.param("id"));
	if (!attachment) return c.json({ error: "Attachment not found" }, 404);
	const object = await c.env.BUCKET.get(attachment.storageKey);
	if (!object) return c.json({ error: "Attachment content not found" }, 404);
	const filename = attachment.filename.replace(/[\x00-\x1f"\\]/g, "_");
	return new Response(object.body, {
		headers: {
			"Content-Type": attachment.mimeType,
			"Content-Length": String(attachment.size),
			"Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`,
		},
	});
});

inboxApi.get("/messages/:id/source", async (c) => {
	const source = await stub(c.env).getMessageSource(c.req.param("id"));
	if (!source) return c.json({ error: "Message not found" }, 404);
	const object = await c.env.BUCKET.get(source.storageKey);
	if (!object) return c.json({ error: "Message source not found" }, 404);
	return new Response(object.body, {
		headers: {
			"Content-Type": source.mediaType ?? "message/rfc822",
			"Content-Length": String(source.size),
			"Content-Disposition": `attachment; filename="message-${c.req.param("id")}.eml"`,
		},
	});
});

export { inboxApi };
