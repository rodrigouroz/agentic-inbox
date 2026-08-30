export type ConversationState = "inbox" | "archive" | "spam" | "trash";

export interface Address {
	email: string;
	displayName: string;
	signature: string;
	active: boolean;
	primary: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface SaveAddressInput {
	email: string;
	displayName?: string;
	signature?: string;
	makePrimary?: boolean;
	now?: string;
}

export interface MessageSourceInput {
	storageKey: string;
	size: number;
	sha256: string;
	mediaType?: string;
}

export interface AttachmentInput {
	id?: string;
	filename: string;
	mimeType: string;
	size: number;
	storageKey: string;
	sha256?: string;
	contentId?: string;
	disposition?: "attachment" | "inline";
}

export interface IncomingMessageInput {
	deliveryKey: string;
	messageId?: string;
	inReplyTo?: string;
	references?: string[];
	receivingAddresses: string[];
	from: string;
	to: string[];
	cc?: string[];
	subject?: string;
	textBody?: string;
	htmlBody?: string;
	sentAt?: string;
	receivedAt?: string;
	source: MessageSourceInput;
	attachments?: AttachmentInput[];
}

export interface OutgoingMessageInput {
	conversationId?: string;
	headerMessageId: string;
	inReplyTo?: string;
	references?: string[];
	from: string;
	to: string[];
	cc?: string[];
	subject: string;
	textBody?: string;
	htmlBody?: string;
	sentAt?: string;
	source: MessageSourceInput;
	attachments?: AttachmentInput[];
}

export interface StoreOutgoingResult {
	messageId: string;
	conversationId: string;
}

export type IngestIncomingResult =
	| {
			status: "stored" | "duplicate";
			messageId: string;
			conversationId: string;
		}
	| {
			status: "rejected";
			reason: "no-active-recipient";
		};

export interface ConversationSummary {
	id: string;
	state: ConversationState;
	followUp: boolean;
	folderId: string | null;
	subject: string;
	lastMessageAt: string;
	messageCount: number;
	unreadCount: number;
	latestSender: string;
	snippet: string;
}

export interface ConversationMessage {
	id: string;
	direction: "incoming" | "outgoing";
	headerMessageId: string | null;
	inReplyTo: string | null;
	references: string[];
	from: string;
	to: string[];
	cc: string[];
	receivingAddresses: string[];
	subject: string;
	textBody: string;
	htmlBody: string;
	sentAt: string | null;
	receivedAt: string | null;
	unread: boolean;
	source: MessageSourceInput;
	attachments: AttachmentInput[];
}

export interface ConversationDetail extends ConversationSummary {
	messages: ConversationMessage[];
}

export interface ListConversationsInput {
	state?: ConversationState;
	folderId?: string | null;
	followUp?: boolean;
	hasOutgoing?: boolean;
	unread?: boolean;
	query?: string;
	from?: string;
	to?: string;
	subject?: string;
	hasAttachment?: boolean;
	dateStart?: string;
	dateEnd?: string;
	limit?: number;
	offset?: number;
}

export interface ConversationListResult {
	conversations: ConversationSummary[];
	totalCount: number;
}

export interface NavigationCounts {
	inbox: number;
	unread: number;
	archive: number;
	spam: number;
	trash: number;
	starred: number;
	drafts: number;
}

export interface SaveDraftInput {
	id?: string;
	conversationId?: string;
	fromAddress: string;
	to?: string[];
	cc?: string[];
	bcc?: string[];
	subject?: string;
	textBody?: string;
	htmlBody?: string;
	now?: string;
}

export interface Draft {
	id: string;
	conversationId: string | null;
	fromAddress: string;
	to: string[];
	cc: string[];
	bcc: string[];
	subject: string;
	textBody: string;
	htmlBody: string;
	updatedAt: string;
}

export interface Correspondent {
	email: string;
	displayName: string;
	messageCount: number;
	lastMessageAt: string;
}

export interface PermanentDeleteResult {
	deleted: boolean;
	storageKeys: string[];
}

export interface Folder {
	id: string;
	name: string;
	createdAt: string;
}

export interface PushSubscriptionInput {
	endpoint: string;
	expirationTime: number | null;
	keys: {
		p256dh: string;
		auth: string;
	};
}

export interface IncomingPushNotification {
	conversationId: string;
	messageId: string;
	from: string;
	subject?: string;
}

export interface PushDeliveryResult {
	sent: number;
	failed: number;
	removed: number;
	skipped: "not-configured" | "no-subscriptions" | null;
}
