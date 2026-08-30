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
	const limit = Number(c.req.query("limit") ?? 50);
	const offset = Number(c.req.query("offset") ?? 0);
	return c.json(
		await stub(c.env).listConversations({
			...(state.data ? { state: state.data } : {}),
			...(followUp === "true" ? { followUp: true } : {}),
			...(sent === "true" ? { hasOutgoing: true } : {}),
			limit: Number.isFinite(limit) ? limit : 50,
			offset: Number.isFinite(offset) ? offset : 0,
		}),
	);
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

export { inboxApi };
