import PostalMime, { type Address, type Attachment } from "postal-mime";

export const INBOX_OBJECT_NAME = "primary";
const MAX_EMAIL_SIZE = 25 * 1024 * 1024;

export interface InboundEmail {
	readonly from: string;
	readonly to: string;
	readonly raw: ReadableStream<Uint8Array>;
	readonly rawSize: number;
	setReject(reason: string): void;
}

export type ReceiveEmailResult =
	| { status: "stored" | "duplicate"; conversationId: string; messageId: string }
	| { status: "rejected"; reason: string };

interface ReceiveEnv {
	INBOX: Cloudflare.Env["INBOX"];
	BUCKET: Cloudflare.Env["BUCKET"];
	EMAIL_ADDRESSES?: string[];
}

function flattenAddresses(addresses: Address[] | undefined): string[] {
	return (addresses ?? []).flatMap((address) => {
		if (address.group) {
			return address.group.map((member) => member.address.toLowerCase());
		}
		return address.address ? [address.address.toLowerCase()] : [];
	});
}

function parseReferences(value?: string): string[] {
	if (!value) return [];
	return value.match(/<[^>]+>/g) ?? value.split(/\s+/).filter(Boolean);
}

function safeFilename(filename: string | null): string {
	return (filename || "untitled").replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_");
}

function asBytes(content: Attachment["content"]): Uint8Array {
	if (typeof content === "string") return new TextEncoder().encode(content);
	if (content instanceof Uint8Array) return content;
	return new Uint8Array(content);
}

async function sha256(bytes: ArrayBuffer | Uint8Array): Promise<string> {
	const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	const digestInput = new Uint8Array(input.byteLength);
	digestInput.set(input);
	const digest = await crypto.subtle.digest("SHA-256", digestInput.buffer);
	return [...new Uint8Array(digest)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function isoDate(value?: string): string | undefined {
	if (!value) return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export async function receiveEmail(
	message: InboundEmail,
	env: ReceiveEnv,
	ctx?: ExecutionContext,
): Promise<ReceiveEmailResult> {
	const recipient = message.to.trim().toLowerCase();
	const inbox = env.INBOX.getByName(INBOX_OBJECT_NAME);
	const configured = (env.EMAIL_ADDRESSES ?? []).map((address) => address.trim().toLowerCase());
	if (!(await inbox.isActiveAddress(recipient)) && configured.includes(recipient)) {
		await inbox.saveAddress({
			email: recipient,
			displayName: recipient === "hello@rodrigouroz.com" ? "Rodrigo Uroz" : recipient.split("@")[0],
		});
	}
	if (!(await inbox.isActiveAddress(recipient))) {
		const reason = "Recipient address is not active";
		message.setReject(reason);
		return { status: "rejected", reason };
	}
	if (message.rawSize <= 0 || message.rawSize > MAX_EMAIL_SIZE) {
		const reason = "Message size is invalid or exceeds 25 MiB";
		message.setReject(reason);
		return { status: "rejected", reason };
	}

	const raw = await new Response(message.raw).arrayBuffer();
	if (raw.byteLength !== message.rawSize) {
		throw new Error(
			`Raw message size mismatch: expected ${message.rawSize}, received ${raw.byteLength}`,
		);
	}
	const sourceSha256 = await sha256(raw);
	const sourceKey = `sources/${sourceSha256}.eml`;
	const parsed = await PostalMime.parse(raw);
	const attachments = await Promise.all(
		parsed.attachments.map(async (attachment, index) => {
			const bytes = asBytes(attachment.content);
			const attachmentSha256 = await sha256(bytes);
			const filename = safeFilename(attachment.filename);
			const id = `${sourceSha256}-${index}`;
			return {
				bytes,
				metadata: {
					id,
					filename,
					mimeType: attachment.mimeType,
					size: bytes.byteLength,
					storageKey: `attachments/${sourceSha256}/${index}-${attachmentSha256}/${filename}`,
					sha256: attachmentSha256,
					...(attachment.contentId ? { contentId: attachment.contentId } : {}),
					disposition: attachment.disposition === "inline" ? "inline" as const : "attachment" as const,
				},
			};
		}),
	);

	await env.BUCKET.put(sourceKey, raw, {
		httpMetadata: { contentType: "message/rfc822" },
		customMetadata: { sha256: sourceSha256 },
	});
	for (const attachment of attachments) {
		await env.BUCKET.put(attachment.metadata.storageKey, attachment.bytes, {
			httpMetadata: { contentType: attachment.metadata.mimeType },
			customMetadata: { sha256: attachment.metadata.sha256 },
		});
	}

	const result = await inbox.ingestIncomingMessage({
		deliveryKey: sourceSha256,
		messageId: parsed.messageId,
		inReplyTo: parsed.inReplyTo,
		references: parseReferences(parsed.references),
		receivingAddresses: [recipient],
		from: flattenAddresses(parsed.from ? [parsed.from] : [])[0] ?? message.from,
		to: flattenAddresses(parsed.to).length > 0
			? flattenAddresses(parsed.to)
			: [recipient],
		cc: flattenAddresses(parsed.cc),
		subject: parsed.subject,
		textBody: parsed.text,
		htmlBody: parsed.html,
		sentAt: isoDate(parsed.date),
		receivedAt: new Date().toISOString(),
		source: {
			storageKey: sourceKey,
			size: raw.byteLength,
			sha256: sourceSha256,
			mediaType: "message/rfc822",
		},
		attachments: attachments.map(({ metadata }) => metadata),
	});
	if (result.status === "rejected") {
		const reason = "Recipient address became inactive during delivery";
		message.setReject(reason);
		return { status: "rejected", reason };
	}
	if (result.status === "stored") {
		const notification = inbox.sendPushNotification({
			conversationId: result.conversationId,
			messageId: result.messageId,
			from: flattenAddresses(parsed.from ? [parsed.from] : [])[0] ?? message.from,
			subject: parsed.subject,
		}).catch((error: unknown) => {
			console.error(JSON.stringify({
				message: "incoming email push failed",
				error: error instanceof Error ? error.message : String(error),
			}));
		});
		if (ctx) {
			ctx.waitUntil(notification);
		} else {
			await notification;
		}
	}
	return result;
}
