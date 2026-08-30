import { sendEmail } from "../email-sender";
import type { AttachmentInput, ConversationMessage } from "./types";

const MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const MESSAGE_OVERHEAD_BYTES = 64 * 1024;

function encodedAttachmentSize(size: number): number {
	return Math.ceil(size / 3) * 4;
}

export interface OutgoingAttachment {
	filename: string;
	mimeType: string;
	content: string;
}

export interface SendMessageInput {
	conversationId?: string;
	from: string;
	to: string[];
	cc?: string[];
	bcc?: string[];
	subject: string;
	textBody: string;
	htmlBody?: string;
	attachments?: OutgoingAttachment[];
}

interface SendEnv {
	EMAIL: SendEmail;
	BUCKET: R2Bucket;
	INBOX: Cloudflare.Env["INBOX"];
}

function normalizeMessageId(value: string): string {
	return value.trim().replace(/^<|>$/g, "");
}

function headerValue(value: string): string {
	return value.replace(/[\r\n]+/g, " ").trim();
}

function unique(values: Array<string | null | undefined>): string[] {
	return [...new Set(values.filter((value): value is string => Boolean(value)).map(normalizeMessageId))];
}

function base64Bytes(content: string): Uint8Array {
	const binary = atob(content);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes;
}

async function sha256(bytes: Uint8Array): Promise<string> {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
	return [...new Uint8Array(digest)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function buildCanonicalSource(
	input: SendMessageInput,
	messageId: string,
	sentAt: string,
	inReplyTo: string | null,
	references: string[],
): Uint8Array {
	const headers = [
		`From: ${headerValue(input.from)}`,
		`To: ${input.to.map(headerValue).join(", ")}`,
		...(input.cc?.length ? [`Cc: ${input.cc.map(headerValue).join(", ")}`] : []),
		`Subject: ${headerValue(input.subject)}`,
		`Date: ${new Date(sentAt).toUTCString()}`,
		`Message-ID: <${normalizeMessageId(messageId)}>`,
		...(inReplyTo ? [`In-Reply-To: <${normalizeMessageId(inReplyTo)}>`] : []),
		...(references.length
			? [`References: ${references.map((value) => `<${normalizeMessageId(value)}>`).join(" ")}`]
			: []),
		"MIME-Version: 1.0",
	];

	const attachments = input.attachments ?? [];
	if (attachments.length === 0 && !input.htmlBody) {
		return new TextEncoder().encode(
			[...headers, 'Content-Type: text/plain; charset="utf-8"', "", input.textBody, ""].join("\r\n"),
		);
	}

	const mixedBoundary = `mixed-${crypto.randomUUID()}`;
	const alternativeBoundary = `alternative-${crypto.randomUUID()}`;
	const lines = [
		...headers,
		`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
		"",
		`--${mixedBoundary}`,
		`Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
		"",
		`--${alternativeBoundary}`,
		'Content-Type: text/plain; charset="utf-8"',
		"",
		input.textBody,
		`--${alternativeBoundary}`,
		'Content-Type: text/html; charset="utf-8"',
		"",
		input.htmlBody ?? input.textBody.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>"),
		`--${alternativeBoundary}--`,
	];

	for (const attachment of attachments) {
		lines.push(
			`--${mixedBoundary}`,
			`Content-Type: ${headerValue(attachment.mimeType)}; name="${headerValue(attachment.filename)}"`,
			`Content-Disposition: attachment; filename="${headerValue(attachment.filename)}"`,
			"Content-Transfer-Encoding: base64",
			"",
			attachment.content,
		);
	}
	lines.push(`--${mixedBoundary}--`, "");
	return new TextEncoder().encode(lines.join("\r\n"));
}

function replyHeaders(messages: ConversationMessage[]): {
	inReplyTo: string | null;
	references: string[];
} {
	const target = [...messages].reverse().find((message) => message.headerMessageId);
	if (!target?.headerMessageId) return { inReplyTo: null, references: [] };
	return {
		inReplyTo: target.headerMessageId,
		references: unique([...target.references, target.headerMessageId]),
	};
}

export async function sendMessage(input: SendMessageInput, env: SendEnv) {
	const inbox = env.INBOX.getByName("primary");
	const addresses = await inbox.listAddresses();
	const sender = addresses.find((address) => address.active && address.email === input.from.toLowerCase());
	if (!sender) {
		throw new Error("Sender must be an active address");
	}

	const conversation = input.conversationId
		? await inbox.getConversation(input.conversationId)
		: null;
	if (input.conversationId && !conversation) throw new Error("Conversation not found");
	const { inReplyTo, references } = conversation
		? replyHeaders(conversation.messages)
		: { inReplyTo: null, references: [] };

	const attachmentBytes = (input.attachments ?? []).map((attachment) => ({
		attachment,
		bytes: base64Bytes(attachment.content),
	}));
	const estimatedSize = MESSAGE_OVERHEAD_BYTES
		+ new TextEncoder().encode(input.textBody + (input.htmlBody ?? "")).byteLength
		+ attachmentBytes.reduce((total, item) => total + encodedAttachmentSize(item.bytes.byteLength), 0);
	if (estimatedSize > MAX_MESSAGE_BYTES) {
		throw new Error("The message exceeds Cloudflare's 5 MiB sending limit");
	}

	const result = await sendEmail(env.EMAIL, {
		from: sender.displayName ? { email: input.from, name: sender.displayName } : input.from,
		to: input.to,
		cc: input.cc,
		bcc: input.bcc,
		subject: input.subject,
		text: input.textBody,
		html: input.htmlBody,
		attachments: input.attachments?.map((attachment) => ({
			content: attachment.content,
			filename: attachment.filename,
			type: attachment.mimeType,
			disposition: "attachment",
		})),
		...(inReplyTo
			? {
				headers: {
					"In-Reply-To": `<${normalizeMessageId(inReplyTo)}>`,
					References: references.map((value) => `<${normalizeMessageId(value)}>`).join(" "),
				},
			}
			: {}),
	});

	const sentAt = new Date().toISOString();
	const source = buildCanonicalSource(input, result.messageId, sentAt, inReplyTo, references);
	const sourceHash = await sha256(source);
	const sourceKey = `sources/outgoing/${sourceHash}.eml`;
	await env.BUCKET.put(sourceKey, source, {
		httpMetadata: { contentType: "message/rfc822" },
		customMetadata: { sha256: sourceHash },
	});

	const storedAttachments: AttachmentInput[] = [];
	for (const [index, { attachment, bytes }] of attachmentBytes.entries()) {
		const hash = await sha256(bytes);
		const filename = attachment.filename.replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_") || "attachment";
		const storageKey = `attachments/outgoing/${sourceHash}/${index}-${hash}/${filename}`;
		await env.BUCKET.put(storageKey, bytes, {
			httpMetadata: { contentType: attachment.mimeType },
			customMetadata: { sha256: hash },
		});
		storedAttachments.push({
			filename,
			mimeType: attachment.mimeType,
			size: bytes.byteLength,
			storageKey,
			sha256: hash,
			disposition: "attachment",
		});
	}

	return inbox.storeOutgoingMessage({
		conversationId: input.conversationId,
		headerMessageId: result.messageId,
		...(inReplyTo ? { inReplyTo } : {}),
		references,
		from: input.from,
		to: input.to,
		cc: input.cc,
		subject: input.subject,
		textBody: input.textBody,
		htmlBody: input.htmlBody,
		sentAt,
		source: {
			storageKey: sourceKey,
			size: source.byteLength,
			sha256: sourceHash,
			mediaType: "message/rfc822",
		},
		attachments: storedAttachments,
	});
}
