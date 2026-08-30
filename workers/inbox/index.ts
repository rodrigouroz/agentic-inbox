import { DurableObject } from "cloudflare:workers";
import type { Env } from "../types";
import { applyInboxMigrations } from "./migrations";
import {
	RECIPIENT_FOLDERS,
	recipientFolderName,
} from "./recipient-folders";
import {
	buildIncomingNotification,
	deliverPushNotifications,
} from "./push";
import type {
	Address,
	AttachmentInput,
	ConversationDetail,
	ConversationListResult,
	ConversationMessage,
	ConversationState,
	ConversationSummary,
	Correspondent,
	Draft,
	Folder,
	IncomingPushNotification,
	IncomingMessageInput,
	IngestIncomingResult,
	ListConversationsInput,
	MessageSourceInput,
	NavigationCounts,
	OutgoingMessageInput,
	PermanentDeleteResult,
	PushDeliveryResult,
	PushSubscriptionInput,
	SaveAddressInput,
	SaveDraftInput,
	StoreOutgoingResult,
} from "./types";

export type {
	Address,
	AttachmentInput,
	ConversationDetail,
	ConversationListResult,
	ConversationMessage,
	ConversationState,
	ConversationSummary,
	Correspondent,
	Draft,
	Folder,
	IncomingPushNotification,
	IncomingMessageInput,
	IngestIncomingResult,
	ListConversationsInput,
	MessageSourceInput,
	NavigationCounts,
	OutgoingMessageInput,
	PermanentDeleteResult,
	PushDeliveryResult,
	PushSubscriptionInput,
	SaveAddressInput,
	SaveDraftInput,
	StoreOutgoingResult,
} from "./types";

interface AddressRow extends Record<string, SqlStorageValue> {
	email: string;
	display_name: string;
	signature: string;
	active: number;
	is_primary: number;
	created_at: string;
	updated_at: string;
}

interface ConversationRow extends Record<string, SqlStorageValue> {
	id: string;
	state: ConversationState;
	follow_up: number;
	folder_id: string | null;
	subject: string;
	last_message_at: string;
	message_count: number;
	unread_count: number;
	latest_sender: string;
	snippet: string;
}

interface MessageRow extends Record<string, SqlStorageValue> {
	id: string;
	direction: "incoming" | "outgoing";
	header_message_id: string | null;
	in_reply_to: string | null;
	references_json: string;
	from_address: string;
	to_json: string;
	cc_json: string;
	subject: string;
	text_body: string;
	html_body: string;
	sent_at: string | null;
	received_at: string | null;
	unread: number;
	source_storage_key: string;
	source_size: number;
	source_sha256: string;
	source_media_type: string;
}

interface DraftRow extends Record<string, SqlStorageValue> {
	id: string;
	conversation_id: string | null;
	from_address: string;
	to_json: string;
	cc_json: string;
	bcc_json: string;
	subject: string;
	text_body: string;
	html_body: string;
	updated_at: string;
}

interface FolderRow extends Record<string, SqlStorageValue> {
	id: string;
	name: string;
	created_at: string;
}

interface PushSubscriptionRow extends Record<string, SqlStorageValue> {
	endpoint: string;
	expiration_time: number | null;
	p256dh: string;
	auth: string;
}

const CONVERSATION_STATES = new Set<ConversationState>([
	"inbox",
	"archive",
	"spam",
	"trash",
]);

const conversationSummarySql = `
	SELECT
		c.id,
		c.state,
		c.follow_up,
		c.folder_id,
		COALESCE((
			SELECT m.subject FROM messages m
			WHERE m.conversation_id = c.id
			ORDER BY COALESCE(m.received_at, m.sent_at, m.created_at) DESC, m.created_at DESC
			LIMIT 1
		), '') AS subject,
		c.last_message_at,
		(SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
		(SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.unread = 1) AS unread_count,
		COALESCE((
			SELECT m.from_address FROM messages m
			WHERE m.conversation_id = c.id
			ORDER BY COALESCE(m.received_at, m.sent_at, m.created_at) DESC, m.created_at DESC
			LIMIT 1
		), '') AS latest_sender,
		COALESCE((
			SELECT CASE WHEN m.text_body != '' THEN m.text_body ELSE m.html_body END
			FROM messages m
			WHERE m.conversation_id = c.id
			ORDER BY COALESCE(m.received_at, m.sent_at, m.created_at) DESC, m.created_at DESC
			LIMIT 1
		), '') AS snippet
	FROM conversations c
`;

function now(input?: string): string {
	return input ?? new Date().toISOString();
}

function normalizeEmail(value: string): string {
	const email = value.trim().toLowerCase();
	if (!email || !email.includes("@")) {
		throw new Error(`Invalid email address: ${value}`);
	}
	return email;
}

function normalizeMessageId(value?: string): string | null {
	const normalized = value?.trim().replace(/^<|>$/g, "").toLowerCase();
	return normalized || null;
}

function parseStringArray(value: string): string[] {
	const parsed: unknown = JSON.parse(value);
	return Array.isArray(parsed) && parsed.every((item) => typeof item === "string")
		? parsed
		: [];
}

function ftsQuery(value: string): string | null {
	const tokens = value.match(/[\p{L}\p{N}_+-]+/gu) ?? [];
	if (tokens.length === 0) return null;
	return tokens
		.slice(0, 20)
		.map((token) => `"${token.replaceAll('"', '""')}"*`)
		.join(" AND ");
}

function likeValue(value: string): string {
	return `%${value
		.trim()
		.toLowerCase()
		.replaceAll("\\", "\\\\")
		.replaceAll("%", "\\%")
		.replaceAll("_", "\\_")}%`;
}

function mapAddress(row: AddressRow): Address {
	return {
		email: row.email,
		displayName: row.display_name,
		signature: row.signature,
		active: row.active === 1,
		primary: row.is_primary === 1,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

function mapConversation(row: ConversationRow): ConversationSummary {
	return {
		id: row.id,
		state: row.state,
		followUp: row.follow_up === 1,
		folderId: row.folder_id,
		subject: row.subject,
		lastMessageAt: row.last_message_at,
		messageCount: row.message_count,
		unreadCount: row.unread_count,
		latestSender: row.latest_sender,
		snippet: row.snippet,
	};
}

function mapDraft(row: DraftRow): Draft {
	return {
		id: row.id,
		conversationId: row.conversation_id,
		fromAddress: row.from_address,
		to: parseStringArray(row.to_json),
		cc: parseStringArray(row.cc_json),
		bcc: parseStringArray(row.bcc_json),
		subject: row.subject,
		textBody: row.text_body,
		htmlBody: row.html_body,
		updatedAt: row.updated_at,
	};
}

export class InboxDO extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		applyInboxMigrations(this.ctx.storage);
	}

	async saveAddress(input: SaveAddressInput): Promise<Address> {
		const email = normalizeEmail(input.email);
		const timestamp = now(input.now);
		const existing = this.ctx.storage.sql
			.exec<AddressRow>("SELECT * FROM addresses WHERE email = ?", email)
			.toArray()[0];
		const addressCount = this.ctx.storage.sql
			.exec<{ count: number }>("SELECT COUNT(*) AS count FROM addresses")
			.one().count;
		const makePrimary = input.makePrimary === true || addressCount === 0;
		const primary = makePrimary ? 1 : (existing?.is_primary ?? 0);

		this.ctx.storage.transactionSync(() => {
			if (makePrimary) {
				this.ctx.storage.sql.exec("UPDATE addresses SET is_primary = 0");
			}
			this.ctx.storage.sql.exec(
				`INSERT INTO addresses (
					email, display_name, signature, active, is_primary, created_at, updated_at
				) VALUES (?, ?, ?, 1, ?, ?, ?)
				ON CONFLICT(email) DO UPDATE SET
					display_name = excluded.display_name,
					signature = excluded.signature,
					active = 1,
					is_primary = excluded.is_primary,
					updated_at = excluded.updated_at`,
				email,
				input.displayName ?? existing?.display_name ?? "",
				input.signature ?? existing?.signature ?? "",
				primary,
				existing?.created_at ?? timestamp,
				timestamp,
			);
		});

		return mapAddress(
			this.ctx.storage.sql
				.exec<AddressRow>("SELECT * FROM addresses WHERE email = ?", email)
				.one(),
		);
	}

	async listAddresses(): Promise<Address[]> {
		return this.ctx.storage.sql
			.exec<AddressRow>(
				"SELECT * FROM addresses ORDER BY is_primary DESC, email ASC",
			)
			.toArray()
			.map(mapAddress);
	}

	async savePushSubscription(
		input: PushSubscriptionInput,
	): Promise<{ endpoint: string }> {
		const endpoint = input.endpoint.trim();
		let endpointUrl: URL;
		try {
			endpointUrl = new URL(endpoint);
		} catch {
			throw new Error("Invalid push endpoint");
		}
		if (endpointUrl.protocol !== "https:") {
			throw new Error("Push endpoint must use HTTPS");
		}
		if (!input.keys.p256dh.trim() || !input.keys.auth.trim()) {
			throw new Error("Push subscription keys are required");
		}

		const timestamp = new Date().toISOString();
		this.ctx.storage.sql.exec(
			`INSERT INTO push_subscriptions (
				endpoint, expiration_time, p256dh, auth, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(endpoint) DO UPDATE SET
				expiration_time = excluded.expiration_time,
				p256dh = excluded.p256dh,
				auth = excluded.auth,
				updated_at = excluded.updated_at`,
			endpoint,
			input.expirationTime,
			input.keys.p256dh,
			input.keys.auth,
			timestamp,
			timestamp,
		);
		return { endpoint };
	}

	async deletePushSubscription(endpoint: string): Promise<boolean> {
		return (
			this.ctx.storage.sql
				.exec(
					"DELETE FROM push_subscriptions WHERE endpoint = ? RETURNING endpoint",
					endpoint.trim(),
				)
				.toArray().length === 1
		);
	}

	async getPushSubscriptionCount(): Promise<number> {
		return this.ctx.storage.sql
			.exec<{ count: number }>("SELECT COUNT(*) AS count FROM push_subscriptions")
			.one().count;
	}

	async sendPushNotification(
		input: IncomingPushNotification,
	): Promise<PushDeliveryResult> {
		const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = this.env;
		if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
			return {
				sent: 0,
				failed: 0,
				removed: 0,
				skipped: "not-configured",
			};
		}

		const subscriptions = this.ctx.storage.sql
			.exec<PushSubscriptionRow>("SELECT * FROM push_subscriptions")
			.toArray()
			.map((row): PushSubscriptionInput => ({
				endpoint: row.endpoint,
				expirationTime: row.expiration_time,
				keys: { p256dh: row.p256dh, auth: row.auth },
			}));
		if (subscriptions.length === 0) {
			return {
				sent: 0,
				failed: 0,
				removed: 0,
				skipped: "no-subscriptions",
			};
		}

		const delivery = await deliverPushNotifications(
			subscriptions,
			buildIncomingNotification(input),
			{
				publicKey: VAPID_PUBLIC_KEY,
				privateKey: VAPID_PRIVATE_KEY,
				subject: VAPID_SUBJECT,
			},
		);
		for (const deadEndpoint of delivery.deadEndpoints) {
			this.ctx.storage.sql.exec(
				"DELETE FROM push_subscriptions WHERE endpoint = ?",
				deadEndpoint,
			);
		}
		if (delivery.result.failed > 0) {
			console.error(JSON.stringify({
				message: "push delivery failed",
				failed: delivery.result.failed,
				removed: delivery.result.removed,
			}));
		}
		return delivery.result;
	}

	async isActiveAddress(rawEmail: string): Promise<boolean> {
		const email = normalizeEmail(rawEmail);
		return (
			this.ctx.storage.sql
				.exec<{ email: string }>(
					"SELECT email FROM addresses WHERE email = ? AND active = 1",
					email,
				)
				.toArray().length === 1
		);
	}

	async setPrimaryAddress(rawEmail: string): Promise<Address> {
		const email = normalizeEmail(rawEmail);
		const address = this.ctx.storage.sql
			.exec<AddressRow>(
				"SELECT * FROM addresses WHERE email = ? AND active = 1",
				email,
			)
			.toArray()[0];
		if (!address) throw new Error("Primary address must be active");

		this.ctx.storage.transactionSync(() => {
			this.ctx.storage.sql.exec("UPDATE addresses SET is_primary = 0");
			this.ctx.storage.sql.exec(
				"UPDATE addresses SET is_primary = 1, updated_at = ? WHERE email = ?",
				new Date().toISOString(),
				email,
			);
		});

		return mapAddress(
			this.ctx.storage.sql
				.exec<AddressRow>("SELECT * FROM addresses WHERE email = ?", email)
				.one(),
		);
	}

	async deactivateAddress(rawEmail: string): Promise<Address> {
		const email = normalizeEmail(rawEmail);
		const address = this.ctx.storage.sql
			.exec<AddressRow>("SELECT * FROM addresses WHERE email = ?", email)
			.toArray()[0];
		if (!address) throw new Error("Address not found");
		if (address.is_primary === 1) {
			throw new Error("Choose another primary address before deactivating this one");
		}

		this.ctx.storage.sql.exec(
			"UPDATE addresses SET active = 0, updated_at = ? WHERE email = ?",
			new Date().toISOString(),
			email,
		);
		return mapAddress(
			this.ctx.storage.sql
				.exec<AddressRow>("SELECT * FROM addresses WHERE email = ?", email)
				.one(),
		);
	}

	private recipientFolderId(recipients: readonly string[]): string | null {
		const folderName = recipientFolderName(recipients);
		if (folderName === null) return null;
		const existing = this.ctx.storage.sql
			.exec<FolderRow>("SELECT * FROM folders WHERE name = ?", folderName)
			.toArray()[0];
		if (existing) return existing.id;

		const configuredFolder = Object.values(RECIPIENT_FOLDERS).find(
			(folder) => folder.name === folderName,
		);
		if (!configuredFolder) throw new Error("Recipient folder is not configured");
		this.ctx.storage.sql.exec(
			"INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)",
			configuredFolder.id,
			configuredFolder.name,
			new Date().toISOString(),
		);
		const folder = this.ctx.storage.sql
			.exec<FolderRow>("SELECT * FROM folders WHERE name = ?", folderName)
			.toArray()[0];
		if (!folder) throw new Error(`Could not create recipient folder: ${folderName}`);
		return folder.id;
	}

	private conversationRecipientFolderId(conversationId: string): string | null {
		const recipients = this.ctx.storage.sql
			.exec<{ address: string }>(
				`SELECT DISTINCT recipient.address
				 FROM message_receiving_addresses recipient
				 JOIN messages message ON message.id = recipient.message_id
				 WHERE message.conversation_id = ?`,
				conversationId,
			)
			.toArray()
			.map(({ address }) => address);
		return this.recipientFolderId(recipients);
	}

	async ingestIncomingMessage(
		input: IncomingMessageInput,
	): Promise<IngestIncomingResult> {
		if (!input.deliveryKey.trim()) throw new Error("deliveryKey is required");
		const candidateRecipients = [
			...new Set(input.receivingAddresses.map(normalizeEmail)),
		];
		const activeRecipients = candidateRecipients.filter((address) =>
			this.ctx.storage.sql
				.exec<{ email: string }>(
					"SELECT email FROM addresses WHERE email = ? AND active = 1",
					address,
				)
				.toArray().length === 1,
		);
		if (activeRecipients.length === 0) {
			return { status: "rejected", reason: "no-active-recipient" };
		}

		const duplicate = this.ctx.storage.sql
			.exec<{ id: string; conversation_id: string }>(
				"SELECT id, conversation_id FROM messages WHERE delivery_key = ?",
				input.deliveryKey,
			)
			.toArray()[0];
		if (duplicate) {
			this.ctx.storage.transactionSync(() => {
				for (const address of activeRecipients) {
					this.ctx.storage.sql.exec(
						`INSERT OR IGNORE INTO message_receiving_addresses (message_id, address)
						 VALUES (?, ?)`,
						duplicate.id,
						address,
					);
				}
				this.ctx.storage.sql.exec(
					"UPDATE conversations SET folder_id = ? WHERE id = ?",
					this.conversationRecipientFolderId(duplicate.conversation_id),
					duplicate.conversation_id,
				);
			});
			return {
				status: "duplicate",
				messageId: duplicate.id,
				conversationId: duplicate.conversation_id,
			};
		}

		const references = (input.references ?? [])
			.map((value) => normalizeMessageId(value))
			.filter((value): value is string => value !== null);
		const threadingCandidates = [
			normalizeMessageId(input.inReplyTo),
			...[...references].reverse(),
		].filter((value): value is string => value !== null);
		let conversationId: string | null = null;
		for (const candidate of new Set(threadingCandidates)) {
			const match = this.ctx.storage.sql
				.exec<{ conversation_id: string }>(
					`SELECT conversation_id FROM messages
					 WHERE header_message_id = ?
					 ORDER BY created_at DESC LIMIT 1`,
					candidate,
				)
				.toArray()[0];
			if (match) {
				conversationId = match.conversation_id;
				break;
			}
		}

		const timestamp = now(input.receivedAt);
		const messageId = crypto.randomUUID();
		const isNewConversation = conversationId === null;
		conversationId ??= crypto.randomUUID();
		const headerMessageId = normalizeMessageId(input.messageId);
		const inReplyTo = normalizeMessageId(input.inReplyTo);
		const folderId = this.recipientFolderId(activeRecipients);

		this.ctx.storage.transactionSync(() => {
			if (isNewConversation) {
				this.ctx.storage.sql.exec(
					`INSERT INTO conversations (
						id, state, follow_up, folder_id, created_at, updated_at, last_message_at
					) VALUES (?, 'inbox', 0, ?, ?, ?, ?)`,
					conversationId,
					folderId,
					timestamp,
					timestamp,
					timestamp,
				);
			}

			this.ctx.storage.sql.exec(
				`INSERT INTO messages (
					id, delivery_key, conversation_id, direction, header_message_id,
					in_reply_to, references_json, from_address, to_json, cc_json,
					subject, text_body, html_body, sent_at, received_at, unread,
					source_storage_key, source_size, source_sha256, source_media_type,
					created_at
				) VALUES (?, ?, ?, 'incoming', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
				messageId,
				input.deliveryKey,
				conversationId,
				headerMessageId,
				inReplyTo,
				JSON.stringify(references),
				normalizeEmail(input.from),
				JSON.stringify(input.to.map(normalizeEmail)),
				JSON.stringify((input.cc ?? []).map(normalizeEmail)),
				input.subject ?? "",
				input.textBody ?? "",
				input.htmlBody ?? "",
				input.sentAt ?? null,
				timestamp,
				input.source.storageKey,
				input.source.size,
				input.source.sha256,
				input.source.mediaType ?? "message/rfc822",
				timestamp,
			);

			for (const address of activeRecipients) {
				this.ctx.storage.sql.exec(
					`INSERT INTO message_receiving_addresses (message_id, address)
					 VALUES (?, ?)`,
					messageId,
					address,
				);
			}

			for (const attachment of input.attachments ?? []) {
				this.insertAttachment(messageId, attachment);
			}
			const conversationFolderId = this.conversationRecipientFolderId(conversationId);

			this.ctx.storage.sql.exec(
				`UPDATE conversations SET
					state = CASE WHEN state = 'archive' THEN 'inbox' ELSE state END,
					folder_id = ?,
					updated_at = ?,
					last_message_at = ?
				 WHERE id = ?`,
				conversationFolderId,
				timestamp,
				timestamp,
				conversationId,
			);
		});

		return { status: "stored", messageId, conversationId };
	}

	async storeOutgoingMessage(
		input: OutgoingMessageInput,
	): Promise<StoreOutgoingResult> {
		const timestamp = now(input.sentAt);
		const messageId = crypto.randomUUID();
		const conversationId = input.conversationId ?? crypto.randomUUID();
		const isNewConversation = input.conversationId === undefined;
		const from = normalizeEmail(input.from);
		const activeSender = this.ctx.storage.sql
			.exec<{ email: string }>(
				"SELECT email FROM addresses WHERE email = ? AND active = 1",
				from,
			)
			.toArray()[0];
		if (!activeSender) throw new Error("Sender must be an active address");

		if (!isNewConversation) {
			const conversation = this.ctx.storage.sql
				.exec<{ id: string }>("SELECT id FROM conversations WHERE id = ?", conversationId)
				.toArray()[0];
			if (!conversation) throw new Error("Conversation not found");
		}

		const references = (input.references ?? [])
			.map((value) => normalizeMessageId(value))
			.filter((value): value is string => value !== null);
		const headerMessageId = normalizeMessageId(input.headerMessageId);
		if (!headerMessageId) throw new Error("headerMessageId is required");

		this.ctx.storage.transactionSync(() => {
			if (isNewConversation) {
				this.ctx.storage.sql.exec(
					`INSERT INTO conversations (
						id, state, follow_up, created_at, updated_at, last_message_at
					) VALUES (?, 'archive', 0, ?, ?, ?)`,
					conversationId,
					timestamp,
					timestamp,
					timestamp,
				);
			}

			this.ctx.storage.sql.exec(
				`INSERT INTO messages (
					id, delivery_key, conversation_id, direction, header_message_id,
					in_reply_to, references_json, from_address, to_json, cc_json,
					subject, text_body, html_body, sent_at, received_at, unread,
					source_storage_key, source_size, source_sha256, source_media_type,
					created_at
				) VALUES (?, ?, ?, 'outgoing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)`,
				messageId,
				`outgoing:${headerMessageId}`,
				conversationId,
				headerMessageId,
				normalizeMessageId(input.inReplyTo),
				JSON.stringify(references),
				from,
				JSON.stringify(input.to.map(normalizeEmail)),
				JSON.stringify((input.cc ?? []).map(normalizeEmail)),
				input.subject,
				input.textBody ?? "",
				input.htmlBody ?? "",
				timestamp,
				input.source.storageKey,
				input.source.size,
				input.source.sha256,
				input.source.mediaType ?? "message/rfc822",
				timestamp,
			);

			for (const attachment of input.attachments ?? []) {
				this.insertAttachment(messageId, attachment);
			}

			this.ctx.storage.sql.exec(
				`UPDATE conversations SET state = 'archive', updated_at = ?, last_message_at = ?
				 WHERE id = ?`,
				timestamp,
				timestamp,
				conversationId,
			);
		});

		return { messageId, conversationId };
	}

	async listConversations(
		input: ListConversationsInput = {},
	): Promise<ConversationSummary[]> {
		return (await this.findConversations(input)).conversations;
	}

	async findConversations(
		input: ListConversationsInput = {},
	): Promise<ConversationListResult> {
		const limit = Math.min(Math.max(input.limit ?? 25, 0), 100);
		const offset = Math.max(input.offset ?? 0, 0);
		if (input.state && !CONVERSATION_STATES.has(input.state)) {
			throw new Error("Invalid conversation state");
		}
		const conditions: string[] = [];
		const parameters: (string | number)[] = [];
		if (input.state) {
			conditions.push("c.state = ?");
			parameters.push(input.state);
		}
		if (input.folderId === null) {
			conditions.push("c.folder_id IS NULL");
		} else if (input.folderId !== undefined) {
			conditions.push("c.folder_id = ?");
			parameters.push(input.folderId);
		}
		if (input.followUp !== undefined) {
			conditions.push("c.follow_up = ?");
			parameters.push(input.followUp ? 1 : 0);
		}
		if (input.hasOutgoing === true) {
			conditions.push(
				"EXISTS (SELECT 1 FROM messages sent WHERE sent.conversation_id = c.id AND sent.direction = 'outgoing')",
			);
		}
		if (input.unread !== undefined) {
			conditions.push(`${input.unread ? "" : "NOT "}EXISTS (
				SELECT 1 FROM messages unread_message
				WHERE unread_message.conversation_id = c.id
				AND unread_message.direction = 'incoming'
				AND unread_message.unread = 1
			)`);
		}
		const search = input.query ? ftsQuery(input.query) : null;
		if (search) {
			conditions.push(`EXISTS (
				SELECT 1 FROM message_search
				WHERE message_search.conversation_id = c.id
				AND message_search MATCH ?
			)`);
			parameters.push(search);
		}
		if (input.from?.trim()) {
			conditions.push(`EXISTS (
				SELECT 1 FROM messages sender
				WHERE sender.conversation_id = c.id
				AND LOWER(sender.from_address) LIKE ? ESCAPE '\\'
			)`);
			parameters.push(likeValue(input.from));
		}
		if (input.to?.trim()) {
			conditions.push(`EXISTS (
				SELECT 1 FROM messages recipient
				WHERE recipient.conversation_id = c.id
				AND LOWER(recipient.to_json || ' ' || recipient.cc_json) LIKE ? ESCAPE '\\'
			)`);
			parameters.push(likeValue(input.to));
		}
		if (input.subject?.trim()) {
			conditions.push(`EXISTS (
				SELECT 1 FROM messages subject_message
				WHERE subject_message.conversation_id = c.id
				AND LOWER(subject_message.subject) LIKE ? ESCAPE '\\'
			)`);
			parameters.push(likeValue(input.subject));
		}
		if (input.hasAttachment === true) {
			conditions.push(`EXISTS (
				SELECT 1 FROM messages attachment_message
				JOIN attachments attachment ON attachment.message_id = attachment_message.id
				WHERE attachment_message.conversation_id = c.id
			)`);
		}
		if (input.dateStart) {
			conditions.push("c.last_message_at >= ?");
			parameters.push(input.dateStart);
		}
		if (input.dateEnd) {
			conditions.push("c.last_message_at < ?");
			parameters.push(input.dateEnd);
		}
		const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const totalCount = this.ctx.storage.sql
			.exec<{ count: number }>(
				`SELECT COUNT(*) AS count FROM conversations c ${where}`,
				...parameters,
			)
			.one().count;
		const conversations = this.ctx.storage.sql
			.exec<ConversationRow>(
				`${conversationSummarySql}
				 ${where}
				 ORDER BY c.last_message_at DESC, c.id DESC
				 LIMIT ? OFFSET ?`,
				...parameters,
				limit,
				offset,
			)
			.toArray()
			.map(mapConversation);
		return { conversations, totalCount };
	}

	async getNavigationCounts(): Promise<NavigationCounts> {
		const counts = this.ctx.storage.sql
			.exec<{
				inbox: number;
				unread: number;
				archive: number;
				spam: number;
				trash: number;
				starred: number;
			}>(`
				SELECT
					SUM(CASE WHEN state = 'inbox' THEN 1 ELSE 0 END) AS inbox,
					SUM(CASE WHEN state = 'inbox' AND EXISTS (
						SELECT 1 FROM messages m
						WHERE m.conversation_id = conversations.id AND m.unread = 1
					) THEN 1 ELSE 0 END) AS unread,
					SUM(CASE WHEN state = 'archive' THEN 1 ELSE 0 END) AS archive,
					SUM(CASE WHEN state = 'spam' THEN 1 ELSE 0 END) AS spam,
					SUM(CASE WHEN state = 'trash' THEN 1 ELSE 0 END) AS trash,
					SUM(CASE WHEN follow_up = 1 THEN 1 ELSE 0 END) AS starred
				FROM conversations
			`)
			.one();
		const drafts = this.ctx.storage.sql
			.exec<{ count: number }>("SELECT COUNT(*) AS count FROM drafts")
			.one().count;
		return {
			inbox: counts.inbox ?? 0,
			unread: counts.unread ?? 0,
			archive: counts.archive ?? 0,
			spam: counts.spam ?? 0,
			trash: counts.trash ?? 0,
			starred: counts.starred ?? 0,
			drafts,
		};
	}

	async getConversation(id: string): Promise<ConversationDetail | null> {
		const row = this.ctx.storage.sql
			.exec<ConversationRow>(
				`${conversationSummarySql} WHERE c.id = ?`,
				id,
			)
			.toArray()[0];
		if (!row) return null;

		const messages = this.ctx.storage.sql
			.exec<MessageRow>(
				`SELECT * FROM messages WHERE conversation_id = ?
				 ORDER BY COALESCE(received_at, sent_at, created_at) ASC, created_at ASC`,
				id,
			)
			.toArray()
			.map((message) => this.mapMessage(message));
		return { ...mapConversation(row), messages };
	}

	async setConversationState(
		id: string,
		state: ConversationState,
	): Promise<boolean> {
		if (!CONVERSATION_STATES.has(state)) {
			throw new Error("Invalid conversation state");
		}
		return (
			this.ctx.storage.sql.exec(
				`UPDATE conversations SET state = ?, updated_at = ? WHERE id = ?
				 RETURNING id`,
				state,
				new Date().toISOString(),
				id,
			).toArray().length === 1
		);
	}

	async setFollowUp(id: string, followUp: boolean): Promise<boolean> {
		return (
			this.ctx.storage.sql.exec(
				`UPDATE conversations SET follow_up = ?, updated_at = ? WHERE id = ?
				 RETURNING id`,
				followUp ? 1 : 0,
				new Date().toISOString(),
				id,
			).toArray().length === 1
		);
	}

	async markConversationRead(id: string, read = true): Promise<boolean> {
		const conversation = this.ctx.storage.sql
			.exec<{ id: string }>("SELECT id FROM conversations WHERE id = ?", id)
			.toArray()[0];
		if (!conversation) return false;
		this.ctx.storage.sql
			.exec(
				`UPDATE messages SET unread = ?
				 WHERE conversation_id = ? AND direction = 'incoming'
				 RETURNING id`,
				read ? 0 : 1,
				id,
			)
			.toArray();
		return true;
	}

	async setConversationsState(ids: string[], state: ConversationState): Promise<number> {
		if (!CONVERSATION_STATES.has(state)) throw new Error("Invalid conversation state");
		const uniqueIds = [...new Set(ids)].slice(0, 100);
		if (uniqueIds.length === 0) return 0;
		const placeholders = uniqueIds.map(() => "?").join(", ");
		return this.ctx.storage.sql.exec(
			`UPDATE conversations SET state = ?, updated_at = ?
			 WHERE id IN (${placeholders}) RETURNING id`,
			state,
			new Date().toISOString(),
			...uniqueIds,
		).toArray().length;
	}

	async markConversationsRead(ids: string[], read = true): Promise<number> {
		const uniqueIds = [...new Set(ids)].slice(0, 100);
		if (uniqueIds.length === 0) return 0;
		const placeholders = uniqueIds.map(() => "?").join(", ");
		this.ctx.storage.sql.exec(
			`UPDATE messages SET unread = ?
			 WHERE direction = 'incoming' AND conversation_id IN (${placeholders})`,
			read ? 0 : 1,
			...uniqueIds,
		);
		return this.ctx.storage.sql.exec<{ count: number }>(
			`SELECT COUNT(*) AS count FROM conversations WHERE id IN (${placeholders})`,
			...uniqueIds,
		).one().count;
	}

	async deleteConversationPermanently(id: string): Promise<PermanentDeleteResult> {
		const conversation = this.ctx.storage.sql
			.exec<{ state: ConversationState }>(
				"SELECT state FROM conversations WHERE id = ?",
				id,
			)
			.toArray()[0];
		if (!conversation) return { deleted: false, storageKeys: [] };
		if (conversation.state !== "trash") {
			throw new Error("Only conversations in Trash can be permanently deleted");
		}
		const storageKeys = this.ctx.storage.sql.exec<{ storage_key: string }>(
			`SELECT source_storage_key AS storage_key FROM messages WHERE conversation_id = ?
			 UNION
			 SELECT attachment.storage_key
			 FROM attachments attachment
			 JOIN messages message ON message.id = attachment.message_id
			 WHERE message.conversation_id = ?`,
			id,
			id,
		).toArray().map(({ storage_key }) => storage_key);
		const deleted = this.ctx.storage.sql.exec(
			"DELETE FROM conversations WHERE id = ? RETURNING id",
			id,
		).toArray().length === 1;
		return { deleted, storageKeys };
	}

	async getWritingStyle(): Promise<string> {
		return this.ctx.storage.sql
			.exec<{ writing_style: string }>(
				"SELECT writing_style FROM inbox_settings WHERE id = 1",
			)
			.one().writing_style;
	}

	async setWritingStyle(writingStyle: string): Promise<string> {
		this.ctx.storage.sql.exec(
			"UPDATE inbox_settings SET writing_style = ? WHERE id = 1",
			writingStyle,
		);
		return writingStyle;
	}

	async createFolder(name: string): Promise<Folder> {
		const trimmedName = name.trim();
		if (!trimmedName) throw new Error("Folder name is required");
		const folder: Folder = {
			id: crypto.randomUUID(),
			name: trimmedName,
			createdAt: new Date().toISOString(),
		};
		this.ctx.storage.sql.exec(
			"INSERT INTO folders (id, name, created_at) VALUES (?, ?, ?)",
			folder.id,
			folder.name,
			folder.createdAt,
		);
		return folder;
	}

	async listFolders(): Promise<Folder[]> {
		return this.ctx.storage.sql
			.exec<FolderRow>("SELECT * FROM folders ORDER BY name ASC")
			.toArray()
			.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }));
	}

	async assignConversationToFolder(
		conversationId: string,
		folderId: string | null,
	): Promise<boolean> {
		if (folderId) {
			const folder = this.ctx.storage.sql
				.exec<{ id: string }>("SELECT id FROM folders WHERE id = ?", folderId)
				.toArray()[0];
			if (!folder) throw new Error("Folder not found");
		}
		return (
			this.ctx.storage.sql.exec(
				`UPDATE conversations SET folder_id = ?, updated_at = ? WHERE id = ?
				 RETURNING id`,
				folderId,
				new Date().toISOString(),
				conversationId,
			).toArray().length === 1
		);
	}

	async deleteFolder(id: string): Promise<boolean> {
		return (
			this.ctx.storage.sql.exec(
				`DELETE FROM folders
				 WHERE id = ?
				 AND NOT EXISTS (SELECT 1 FROM conversations WHERE folder_id = ?)
				 RETURNING id`,
				id,
				id,
			).toArray().length === 1
		);
	}

	async saveDraft(input: SaveDraftInput): Promise<Draft> {
		const existingConversationDraft = input.conversationId && !input.id
			? this.ctx.storage.sql.exec<{ id: string }>(
				"SELECT id FROM drafts WHERE conversation_id = ?",
				input.conversationId,
			).toArray()[0]
			: null;
		const id = input.id ?? existingConversationDraft?.id ?? crypto.randomUUID();
		const fromAddress = normalizeEmail(input.fromAddress);
		const activeAddress = this.ctx.storage.sql
			.exec<{ email: string }>(
				"SELECT email FROM addresses WHERE email = ? AND active = 1",
				fromAddress,
			)
			.toArray()[0];
		if (!activeAddress) throw new Error("Draft sender must be an active address");
		if (input.conversationId) {
			const conversation = this.ctx.storage.sql
				.exec<{ id: string }>(
					"SELECT id FROM conversations WHERE id = ?",
					input.conversationId,
				)
				.toArray()[0];
			if (!conversation) throw new Error("Conversation not found");
		}

		const timestamp = now(input.now);
		this.ctx.storage.sql.exec(
			`INSERT INTO drafts (
				id, conversation_id, from_address, to_json, cc_json, bcc_json,
				subject, text_body, html_body, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET
				conversation_id = excluded.conversation_id,
				from_address = excluded.from_address,
				to_json = excluded.to_json,
				cc_json = excluded.cc_json,
				bcc_json = excluded.bcc_json,
				subject = excluded.subject,
				text_body = excluded.text_body,
				html_body = excluded.html_body,
				updated_at = excluded.updated_at`,
			id,
			input.conversationId ?? null,
			fromAddress,
			JSON.stringify((input.to ?? []).map(normalizeEmail)),
			JSON.stringify((input.cc ?? []).map(normalizeEmail)),
			JSON.stringify((input.bcc ?? []).map(normalizeEmail)),
			input.subject ?? "",
			input.textBody ?? "",
			input.htmlBody ?? "",
			timestamp,
		);

		return mapDraft(
			this.ctx.storage.sql
				.exec<DraftRow>("SELECT * FROM drafts WHERE id = ?", id)
				.one(),
		);
	}

	async getDraft(id: string): Promise<Draft | null> {
		const row = this.ctx.storage.sql
			.exec<DraftRow>("SELECT * FROM drafts WHERE id = ?", id)
			.toArray()[0];
		return row ? mapDraft(row) : null;
	}

	async listDrafts(limit = 100, offset = 0): Promise<Draft[]> {
		return this.ctx.storage.sql
			.exec<DraftRow>(
				"SELECT * FROM drafts ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?",
				Math.min(Math.max(limit, 0), 100),
				Math.max(offset, 0),
			)
			.toArray()
			.map(mapDraft);
	}

	async deleteDraft(id: string): Promise<boolean> {
		return (
			this.ctx.storage.sql
				.exec("DELETE FROM drafts WHERE id = ? RETURNING id", id)
				.toArray().length === 1
		);
	}

	async listCorrespondents(limit = 100): Promise<Correspondent[]> {
		const ownAddresses = new Set(
			this.ctx.storage.sql.exec<{ email: string }>("SELECT email FROM addresses")
				.toArray().map(({ email }) => email.toLowerCase()),
		);
		const rows = this.ctx.storage.sql.exec<{
			from_address: string;
			to_json: string;
			cc_json: string;
			message_at: string;
		}>(`SELECT from_address, to_json, cc_json,
			COALESCE(received_at, sent_at, created_at) AS message_at
			FROM messages ORDER BY message_at DESC LIMIT 1000`).toArray();
		const correspondents = new Map<string, Correspondent>();
		for (const row of rows) {
			const addresses = new Set([
				row.from_address,
				...parseStringArray(row.to_json),
				...parseStringArray(row.cc_json),
			]);
			for (const rawAddress of addresses) {
				const email = rawAddress.toLowerCase();
				if (ownAddresses.has(email)) continue;
				const current = correspondents.get(email);
				correspondents.set(email, {
					email,
					displayName: current?.displayName ?? "",
					messageCount: (current?.messageCount ?? 0) + 1,
					lastMessageAt: current?.lastMessageAt ?? row.message_at,
				});
			}
		}
		return [...correspondents.values()]
			.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
			.slice(0, Math.min(Math.max(limit, 0), 200));
	}

	async getMessageSource(messageId: string): Promise<MessageSourceInput | null> {
		const row = this.ctx.storage.sql.exec<{
			storage_key: string;
			size: number;
			sha256: string;
			media_type: string;
		}>(`SELECT source_storage_key AS storage_key, source_size AS size,
			source_sha256 AS sha256, source_media_type AS media_type
			FROM messages WHERE id = ?`, messageId).toArray()[0];
		return row ? {
			storageKey: row.storage_key,
			size: row.size,
			sha256: row.sha256,
			mediaType: row.media_type,
		} : null;
	}

	async getAttachment(id: string): Promise<AttachmentInput | null> {
		const attachment = this.ctx.storage.sql
			.exec<{
				id: string;
				filename: string;
				mime_type: string;
				size: number;
				storage_key: string;
				sha256: string | null;
				content_id: string | null;
				disposition: "attachment" | "inline";
			}>("SELECT * FROM attachments WHERE id = ?", id)
			.toArray()[0];
		if (!attachment) return null;
		return {
			id: attachment.id,
			filename: attachment.filename,
			mimeType: attachment.mime_type,
			size: attachment.size,
			storageKey: attachment.storage_key,
			...(attachment.sha256 ? { sha256: attachment.sha256 } : {}),
			...(attachment.content_id ? { contentId: attachment.content_id } : {}),
			disposition: attachment.disposition,
		};
	}

	private insertAttachment(messageId: string, attachment: AttachmentInput): void {
		this.ctx.storage.sql.exec(
			`INSERT INTO attachments (
				id, message_id, filename, mime_type, size, storage_key,
				sha256, content_id, disposition
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			attachment.id ?? crypto.randomUUID(),
			messageId,
			attachment.filename,
			attachment.mimeType,
			attachment.size,
			attachment.storageKey,
			attachment.sha256 ?? null,
			attachment.contentId ?? null,
			attachment.disposition ?? "attachment",
		);
	}

	private mapMessage(row: MessageRow): ConversationMessage {
		const receivingAddresses = this.ctx.storage.sql
			.exec<{ address: string }>(
				`SELECT address FROM message_receiving_addresses
				 WHERE message_id = ? ORDER BY address ASC`,
				row.id,
			)
			.toArray()
			.map(({ address }) => address);
		const attachments = this.ctx.storage.sql
			.exec<{
				id: string;
				filename: string;
				mime_type: string;
				size: number;
				storage_key: string;
				sha256: string | null;
				content_id: string | null;
				disposition: "attachment" | "inline";
			}>("SELECT * FROM attachments WHERE message_id = ? ORDER BY id ASC", row.id)
			.toArray()
			.map((attachment) => ({
				id: attachment.id,
				filename: attachment.filename,
				mimeType: attachment.mime_type,
				size: attachment.size,
				storageKey: attachment.storage_key,
				...(attachment.sha256 ? { sha256: attachment.sha256 } : {}),
				...(attachment.content_id ? { contentId: attachment.content_id } : {}),
				disposition: attachment.disposition,
			}));

		return {
			id: row.id,
			direction: row.direction,
			headerMessageId: row.header_message_id,
			inReplyTo: row.in_reply_to,
			references: parseStringArray(row.references_json),
			from: row.from_address,
			to: parseStringArray(row.to_json),
			cc: parseStringArray(row.cc_json),
			receivingAddresses,
			subject: row.subject,
			textBody: row.text_body,
			htmlBody: row.html_body,
			sentAt: row.sent_at,
			receivedAt: row.received_at,
			unread: row.unread === 1,
			source: {
				storageKey: row.source_storage_key,
				size: row.source_size,
				sha256: row.source_sha256,
				mediaType: row.source_media_type,
			},
			attachments,
		};
	}
}
