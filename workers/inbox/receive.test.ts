import { env } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { INBOX_OBJECT_NAME, receiveEmail, type InboundEmail } from "./receive";

const rawMessage = [
	"From: Sender <sender@example.com>",
	"To: Rodrigo <hello@rodrigouroz.com>",
	"Message-ID: <receipt-1@sender.example>",
	"Date: Wed, 26 Aug 2026 12:00:00 -0300",
	"Subject: Receipt",
	"MIME-Version: 1.0",
	'Content-Type: multipart/mixed; boundary="boundary-1"',
	"",
	"--boundary-1",
	'Content-Type: text/plain; charset="utf-8"',
	"",
	"Attached is your receipt.",
	"--boundary-1",
	'Content-Type: application/pdf; name="receipt.pdf"',
	"Content-Disposition: attachment; filename=\"receipt.pdf\"",
	"Content-Transfer-Encoding: base64",
	"",
	"JVBERi0xLjQ=",
	"--boundary-1--",
	"",
].join("\r\n");

function inbound(
	raw = rawMessage,
	to = "hello@rodrigouroz.com",
): { message: InboundEmail; rejectedReason: () => string | null } {
	const bytes = new TextEncoder().encode(raw);
	let rejectedReason: string | null = null;
	return {
		message: {
			from: "sender@example.com",
			to,
			raw: new ReadableStream({
				start(controller) {
					controller.enqueue(bytes);
					controller.close();
				},
			}),
			rawSize: bytes.byteLength,
			setReject(reason) {
				rejectedReason = reason;
			},
		},
		rejectedReason: () => rejectedReason,
	};
}

describe("receiveEmail", () => {
	beforeEach(async () => {
		await reset();
	});

	it("rejects an unknown envelope recipient before consuming the message", async () => {
		const delivery = inbound(rawMessage, "unknown@rodrigouroz.com");
		const result = await receiveEmail(delivery.message, env);

		expect(result).toEqual({
			status: "rejected",
			reason: "Recipient address is not active",
		});
		expect(delivery.rejectedReason()).toBe("Recipient address is not active");
		expect((await env.BUCKET.list()).objects).toHaveLength(0);
	});

	it("activates configured aliases and applies their recipient folder", async () => {
		const delivery = inbound(rawMessage, "jobs@rodrigouroz.com");

		const result = await receiveEmail(delivery.message, env);
		if (result.status === "rejected") throw new Error("Expected stored message");
		expect(await env.INBOX.getByName(INBOX_OBJECT_NAME).getConversation(result.conversationId))
			.toMatchObject({ state: "inbox", folderId: "jobs" });
	});

	it("preserves exact MIME and attachments before recording the message", async () => {
		const inbox = env.INBOX.getByName(INBOX_OBJECT_NAME);
		await inbox.saveAddress({ email: "hello@rodrigouroz.com" });
		const delivery = inbound();

		const result = await receiveEmail(delivery.message, env);
		if (result.status === "rejected") throw new Error("Expected stored message");
		expect(result.status).toBe("stored");
		expect(delivery.rejectedReason()).toBeNull();

		const conversation = await inbox.getConversation(result.conversationId);
		expect(conversation).toMatchObject({
			state: "inbox",
			subject: "Receipt",
			messageCount: 1,
			messages: [
				{
					headerMessageId: "receipt-1@sender.example",
					from: "sender@example.com",
					receivingAddresses: ["hello@rodrigouroz.com"],
					attachments: [
						{
							filename: "receipt.pdf",
							mimeType: "application/pdf",
						},
					],
				},
			],
		});
		const message = conversation?.messages[0];
		if (!message) throw new Error("Missing stored message");
		const storedSource = await env.BUCKET.get(message.source.storageKey);
		expect(storedSource).not.toBeNull();
		expect(new TextDecoder().decode(await storedSource!.arrayBuffer())).toBe(
			rawMessage,
		);
		const storedAttachment = await env.BUCKET.get(
			message.attachments[0].storageKey,
		);
		expect(new TextDecoder().decode(await storedAttachment!.arrayBuffer())).toBe(
			"%PDF-1.4",
		);
	});

	it("routes by the SMTP envelope when the To header disagrees", async () => {
		const inbox = env.INBOX.getByName(INBOX_OBJECT_NAME);
		await inbox.saveAddress({ email: "hello@rodrigouroz.com" });
		const raw = rawMessage.replace(
			"To: Rodrigo <hello@rodrigouroz.com>",
			"To: Someone <other@example.com>",
		);

		const result = await receiveEmail(inbound(raw).message, env);
		if (result.status === "rejected") throw new Error("Expected stored message");
		const conversation = await inbox.getConversation(result.conversationId);
		expect(conversation?.messages[0]).toMatchObject({
			to: ["other@example.com"],
			receivingAddresses: ["hello@rodrigouroz.com"],
		});
	});

	it("rejects an oversized message without writing partial state", async () => {
		const inbox = env.INBOX.getByName(INBOX_OBJECT_NAME);
		await inbox.saveAddress({ email: "hello@rodrigouroz.com" });
		const delivery = inbound();
		const oversized: InboundEmail = {
			...delivery.message,
			rawSize: 25 * 1024 * 1024 + 1,
		};

		expect(await receiveEmail(oversized, env)).toMatchObject({
			status: "rejected",
		});
		expect(delivery.rejectedReason()).toContain("25 MiB");
		expect(await inbox.listConversations()).toEqual([]);
		expect((await env.BUCKET.list()).objects).toHaveLength(0);
	});

	it("turns a retried delivery into one message", async () => {
		const inbox = env.INBOX.getByName(INBOX_OBJECT_NAME);
		await inbox.saveAddress({ email: "hello@rodrigouroz.com" });

		const first = await receiveEmail(inbound().message, env);
		const retry = await receiveEmail(inbound().message, env);
		expect([first.status, retry.status]).toEqual(["stored", "duplicate"]);
		expect(await inbox.listConversations()).toMatchObject([
			{ messageCount: 1 },
		]);
	});
});
