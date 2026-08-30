import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { InboxDO } from "./index";
import type { IncomingMessageInput } from "./types";

function inbox() {
	return env.INBOX.getByName(crypto.randomUUID());
}

function incoming(
	overrides: Partial<IncomingMessageInput> = {},
): IncomingMessageInput {
	const deliveryKey = crypto.randomUUID();
	return {
		deliveryKey,
		messageId: `${deliveryKey}@sender.example`,
		receivingAddresses: ["hello@rodrigouroz.com"],
		from: "sender@example.com",
		to: ["hello@rodrigouroz.com"],
		subject: "Hello",
		textBody: "A message",
		receivedAt: "2026-08-26T12:00:00.000Z",
		source: {
			storageKey: `sources/${deliveryKey}.eml`,
			size: 128,
			sha256: deliveryKey,
		},
		...overrides,
	};
}

describe("InboxDO", () => {
	it("keeps exactly one active primary address", async () => {
		const stub = inbox();
		await stub.saveAddress({
			email: "hello@rodrigouroz.com",
			displayName: "Rodrigo",
		});
		await stub.saveAddress({ email: "projects@rodrigouroz.com" });

		expect(await stub.listAddresses()).toMatchObject([
			{ email: "hello@rodrigouroz.com", primary: true, active: true },
			{ email: "projects@rodrigouroz.com", primary: false, active: true },
		]);

		await stub.setPrimaryAddress("projects@rodrigouroz.com");
		await stub.deactivateAddress("hello@rodrigouroz.com");
		const addresses = await stub.listAddresses();
		expect(addresses).toMatchObject([
			{ email: "projects@rodrigouroz.com", primary: true, active: true },
			{ email: "hello@rodrigouroz.com", primary: false, active: false },
		]);
		await runInDurableObject(stub, async (instance: InboxDO) => {
			await expect(
				instance.deactivateAddress("projects@rodrigouroz.com"),
			).rejects.toThrow("Choose another primary address");
		});
	});

	it("rejects mail without an active receiving address", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });

		await expect(
			stub.ingestIncomingMessage(
				incoming({ receivingAddresses: ["unknown@rodrigouroz.com"] }),
			),
		).resolves.toEqual({
			status: "rejected",
			reason: "no-active-recipient",
		});
		expect(await stub.listConversations()).toEqual([]);
	});

	it("routes active recipient aliases into Inbox, Jobs, and Other", async () => {
		const stub = inbox();
		for (const email of [
			"hello@rodrigouroz.com",
			"hola@rodrigouroz.com",
			"jobs@rodrigouroz.com",
			"projects@rodrigouroz.com",
		]) {
			await stub.saveAddress({ email });
		}

		const results = await Promise.all([
			stub.ingestIncomingMessage(incoming({
				deliveryKey: "recipient-hello",
				receivingAddresses: ["hello@rodrigouroz.com"],
			})),
			stub.ingestIncomingMessage(incoming({
				deliveryKey: "recipient-hola",
				receivingAddresses: ["hola@rodrigouroz.com"],
			})),
			stub.ingestIncomingMessage(incoming({
				deliveryKey: "recipient-jobs",
				receivingAddresses: ["jobs@rodrigouroz.com"],
			})),
			stub.ingestIncomingMessage(incoming({
				deliveryKey: "recipient-other",
				receivingAddresses: ["projects@rodrigouroz.com"],
			})),
		]);
		const stored = results.map((result) => {
			if (result.status === "rejected") {
				throw new Error("Expected every configured recipient to be stored");
			}
			return result;
		});

		const folders = await stub.listFolders();
		const jobs = folders.find(({ name }) => name === "Jobs");
		const other = folders.find(({ name }) => name === "Other");
		expect(jobs).toBeDefined();
		expect(other).toBeDefined();
		const inboxConversations = await stub.findConversations({
			state: "inbox",
			folderId: null,
		});
		expect(inboxConversations.totalCount).toBe(2);
		expect(new Set(inboxConversations.conversations.map(({ id }) => id))).toEqual(
			new Set([stored[0].conversationId, stored[1].conversationId]),
		);
		expect(inboxConversations.conversations.every(({ folderId }) => folderId === null)).toBe(true);
		expect(await stub.findConversations({ state: "inbox", folderId: jobs!.id })).toMatchObject({
			totalCount: 1,
			conversations: [{ id: stored[2].conversationId, folderId: jobs!.id }],
		});
		expect(await stub.findConversations({ state: "inbox", folderId: other!.id })).toMatchObject({
			totalCount: 1,
			conversations: [{ id: stored[3].conversationId, folderId: other!.id }],
		});
	});

	it("keeps recipient routing stable across a conversation", async () => {
		const stub = inbox();
		for (const email of [
			"hello@rodrigouroz.com",
			"jobs@rodrigouroz.com",
			"projects@rodrigouroz.com",
		]) {
			await stub.saveAddress({ email });
		}

		const first = await stub.ingestIncomingMessage(incoming({
			deliveryKey: "routing-priority-jobs",
			messageId: "routing-priority-jobs@sender.example",
			receivingAddresses: ["jobs@rodrigouroz.com"],
		}));
		if (first.status === "rejected") throw new Error("Expected stored message");

		await stub.ingestIncomingMessage(incoming({
			deliveryKey: "routing-priority-other",
			messageId: "routing-priority-other@sender.example",
			inReplyTo: "routing-priority-jobs@sender.example",
			receivingAddresses: ["projects@rodrigouroz.com"],
		}));
		const jobs = (await stub.listFolders()).find(({ name }) => name === "Jobs");
		expect(await stub.getConversation(first.conversationId)).toMatchObject({
			folderId: jobs?.id,
		});

		await stub.ingestIncomingMessage(incoming({
			deliveryKey: "routing-priority-inbox",
			messageId: "routing-priority-inbox@sender.example",
			inReplyTo: "routing-priority-other@sender.example",
			receivingAddresses: ["hello@rodrigouroz.com"],
		}));
		await stub.ingestIncomingMessage(incoming({
			deliveryKey: "routing-priority-later-jobs",
			messageId: "routing-priority-later-jobs@sender.example",
			inReplyTo: "routing-priority-inbox@sender.example",
			receivingAddresses: ["jobs@rodrigouroz.com"],
		}));
		expect(await stub.getConversation(first.conversationId)).toMatchObject({
			folderId: null,
			messageCount: 4,
		});
	});

	it("threads only through standard message headers and reopens archive", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		const first = await stub.ingestIncomingMessage(
			incoming({
				deliveryKey: "first-delivery",
				messageId: "<first@sender.example>",
				subject: "Same subject",
			}),
		);
		if (first.status === "rejected") throw new Error("Expected stored message");
		await stub.setConversationState(first.conversationId, "archive");

		const unrelated = await stub.ingestIncomingMessage(
			incoming({
				deliveryKey: "unrelated-delivery",
				messageId: "unrelated@sender.example",
				subject: "Same subject",
				receivedAt: "2026-08-26T12:01:00.000Z",
			}),
		);
		if (unrelated.status === "rejected") throw new Error("Expected stored message");
		expect(unrelated.conversationId).not.toBe(first.conversationId);

		const reply = await stub.ingestIncomingMessage(
			incoming({
				deliveryKey: "reply-delivery",
				messageId: "reply@sender.example",
				inReplyTo: "<FIRST@SENDER.EXAMPLE>",
				subject: "Re: Same subject",
				receivedAt: "2026-08-26T12:02:00.000Z",
			}),
		);
		if (reply.status === "rejected") throw new Error("Expected stored message");
		expect(reply.conversationId).toBe(first.conversationId);

		const reopened = await stub.getConversation(first.conversationId);
		expect(reopened).toMatchObject({
			state: "inbox",
			messageCount: 2,
			unreadCount: 2,
		});
		expect(await stub.markConversationRead(first.conversationId)).toBe(true);
		expect(await stub.getConversation(first.conversationId)).toMatchObject({
			unreadCount: 0,
		});
		expect((await stub.listConversations({ limit: 1 })).length).toBe(1);
		expect((await stub.listConversations({ limit: 1, offset: 1 })).length).toBe(1);
	});

	it("stores sent messages in the same conversation and exposes the Sent view", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		const first = await stub.ingestIncomingMessage(
			incoming({
				deliveryKey: "incoming-before-reply",
				messageId: "incoming@sender.example",
				subject: "A real conversation",
			}),
		);
		if (first.status === "rejected") throw new Error("Expected stored message");

		const sent = await stub.storeOutgoingMessage({
			conversationId: first.conversationId,
			headerMessageId: "cloudflare-message@rodrigouroz.com",
			inReplyTo: "incoming@sender.example",
			references: ["incoming@sender.example"],
			from: "hello@rodrigouroz.com",
			to: ["sender@example.com"],
			subject: "Re: A real conversation",
			textBody: "Thanks!",
			sentAt: "2026-08-26T12:01:00.000Z",
			source: {
				storageKey: "sources/outgoing.eml",
				size: 64,
				sha256: "outgoing-source",
			},
		});

		expect(sent.conversationId).toBe(first.conversationId);
		expect(await stub.getConversation(first.conversationId)).toMatchObject({
			state: "archive",
			messageCount: 2,
			messages: [
				{ direction: "incoming" },
				{
					direction: "outgoing",
					headerMessageId: "cloudflare-message@rodrigouroz.com",
				},
			],
		});
		expect(await stub.listConversations({ hasOutgoing: true })).toMatchObject([
			{ id: first.conversationId, messageCount: 2 },
		]);
	});

	it("deduplicates concurrent deliveries and retains every receiving address", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		await stub.saveAddress({ email: "projects@rodrigouroz.com" });
		const base = incoming({
			deliveryKey: "shared-delivery",
			messageId: "shared@sender.example",
		});

		const results = await Promise.all([
			stub.ingestIncomingMessage(base),
			stub.ingestIncomingMessage({
				...base,
				receivingAddresses: ["projects@rodrigouroz.com"],
			}),
		]);
		expect(results.map(({ status }) => status).sort()).toEqual([
			"duplicate",
			"stored",
		]);
		const stored = results.find(({ status }) => status === "stored");
		if (!stored || stored.status === "rejected") throw new Error("Missing stored result");

		const conversation = await stub.getConversation(stored.conversationId);
		expect(conversation?.messages).toHaveLength(1);
		expect(conversation?.messages[0].receivingAddresses).toEqual([
			"hello@rodrigouroz.com",
			"projects@rodrigouroz.com",
		]);
	});

	it("keeps non-empty folders and normal drafts across object eviction", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		const message = await stub.ingestIncomingMessage(
			incoming({
				attachments: [
					{
						id: "attachment-1",
						filename: "receipt.pdf",
						mimeType: "application/pdf",
						size: 256,
						storageKey: "attachments/receipt.pdf",
					},
				],
			}),
		);
		if (message.status === "rejected") throw new Error("Expected stored message");

		const folder = await stub.createFolder("Receipts");
		expect(
			await stub.assignConversationToFolder(message.conversationId, folder.id),
		).toBe(true);
		expect(await stub.deleteFolder(folder.id)).toBe(false);
		expect(await stub.setFollowUp(message.conversationId, true)).toBe(true);
		expect(await stub.getConversation(message.conversationId)).toMatchObject({
			followUp: true,
			messages: [
				{
					attachments: [
						{
							id: "attachment-1",
							filename: "receipt.pdf",
						},
					],
				},
			],
		});
		await stub.setWritingStyle("Concise and warm.");
		expect(await stub.getWritingStyle()).toBe("Concise and warm.");

		const draft = await stub.saveDraft({
			conversationId: message.conversationId,
			fromAddress: "hello@rodrigouroz.com",
			to: ["sender@example.com"],
			subject: "Re: Hello",
			textBody: "Draft response",
		});
		await evictDurableObject(stub);
		expect(await stub.getDraft(draft.id)).toMatchObject({
			textBody: "Draft response",
			conversationId: message.conversationId,
		});
		expect(await stub.listFolders()).toEqual(expect.arrayContaining([folder]));

		await stub.assignConversationToFolder(message.conversationId, null);
		expect(await stub.deleteFolder(folder.id)).toBe(true);
	});

	it("searches message content with FTS5 and combines structured filters", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		const first = await stub.ingestIncomingMessage(incoming({
			deliveryKey: "search-one",
			messageId: "search-one@sender.example",
			from: "alice@example.com",
			subject: "Quarterly roadmap",
			textBody: "The café migration launches next Tuesday.",
		}));
		if (first.status === "rejected") throw new Error("Expected stored message");
		await stub.ingestIncomingMessage(incoming({
			deliveryKey: "search-two",
			messageId: "search-two@sender.example",
			from: "bob@example.com",
			subject: "Weekend plans",
			textBody: "Lunch on Saturday.",
			receivedAt: "2026-08-27T12:00:00.000Z",
		}));

		expect(await stub.findConversations({ query: "cafe migr", unread: true })).toMatchObject({
			totalCount: 1,
			conversations: [{ id: first.conversationId, subject: "Quarterly roadmap" }],
		});
		expect(await stub.findConversations({ from: "alice", subject: "roadmap" })).toMatchObject({
			totalCount: 1,
			conversations: [{ id: first.conversationId }],
		});
		await stub.markConversationRead(first.conversationId, true);
		expect((await stub.findConversations({ query: "migration", unread: true })).totalCount).toBe(0);
	});

	it("lists reusable drafts and correspondents and protects permanent deletion", async () => {
		const stub = inbox();
		await stub.saveAddress({ email: "hello@rodrigouroz.com" });
		const stored = await stub.ingestIncomingMessage(incoming({
			deliveryKey: "lifecycle-message",
			messageId: "lifecycle@sender.example",
			from: "friend@example.com",
			to: ["hello@rodrigouroz.com", "other@example.com"],
			source: {
				storageKey: "sources/lifecycle-message.eml",
				size: 128,
				sha256: "lifecycle-message",
			},
			attachments: [{
				id: "lifecycle-attachment",
				filename: "notes.txt",
				mimeType: "text/plain",
				size: 5,
				storageKey: "attachments/notes.txt",
			}],
		}));
		if (stored.status === "rejected") throw new Error("Expected stored message");

		const draft = await stub.saveDraft({
			conversationId: stored.conversationId,
			fromAddress: "hello@rodrigouroz.com",
			to: ["friend@example.com"],
			subject: "First draft",
		});
		const updated = await stub.saveDraft({
			conversationId: stored.conversationId,
			fromAddress: "hello@rodrigouroz.com",
			to: ["friend@example.com"],
			subject: "Updated draft",
		});
		expect(updated.id).toBe(draft.id);
		expect(await stub.listDrafts()).toMatchObject([{ id: draft.id, subject: "Updated draft" }]);
		expect(await stub.listCorrespondents()).toMatchObject([
			{ email: "friend@example.com", messageCount: 1 },
			{ email: "other@example.com", messageCount: 1 },
		]);

		await runInDurableObject(stub, async (instance: InboxDO) => {
			await expect(instance.deleteConversationPermanently(stored.conversationId))
				.rejects.toThrow("Only conversations in Trash");
		});
		await stub.setConversationState(stored.conversationId, "trash");
		await expect(stub.deleteConversationPermanently(stored.conversationId)).resolves.toEqual({
			deleted: true,
			storageKeys: expect.arrayContaining([
				"sources/lifecycle-message.eml",
				"attachments/notes.txt",
			]),
		});
		expect(await stub.getConversation(stored.conversationId)).toBeNull();
		expect(await stub.getDraft(draft.id)).toBeNull();
	});

	it("upserts and removes a device push subscription across eviction", async () => {
		const stub = inbox();
		expect(await stub.sendPushNotification({
			conversationId: "conversation-1",
			messageId: "message-1",
			from: "sender@example.com",
			subject: "Hello",
		})).toEqual({
			sent: 0,
			failed: 0,
			removed: 0,
			skipped: "not-configured",
		});
		const endpoint = "https://push.example.test/device-1";
		await stub.savePushSubscription({
			endpoint,
			expirationTime: null,
			keys: { p256dh: "public-key-1", auth: "auth-key-1" },
		});
		await stub.savePushSubscription({
			endpoint,
			expirationTime: 1_800_000_000_000,
			keys: { p256dh: "public-key-2", auth: "auth-key-2" },
		});

		expect(await stub.getPushSubscriptionCount()).toBe(1);
		await evictDurableObject(stub);
		expect(await stub.getPushSubscriptionCount()).toBe(1);
		expect(await stub.deletePushSubscription(endpoint)).toBe(true);
		expect(await stub.deletePushSubscription(endpoint)).toBe(false);
		expect(await stub.getPushSubscriptionCount()).toBe(0);
	});
});
