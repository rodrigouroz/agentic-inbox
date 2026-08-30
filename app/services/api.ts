// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import type {
	ConversationState,
	Email,
	Folder,
	InboxAddress,
	InboxCorrespondent,
	InboxConversation,
	InboxConversationDetail,
	InboxDraft,
	InboxFolder,
	InboxNavigationCounts,
	Mailbox,
	SendInboxMessageInput,
	SaveInboxDraftInput,
} from "~/types";

const REQUEST_TIMEOUT_MS = 30_000;
let isRedirectingToLogin = false;

function redirectToAccessLogin() {
	if (typeof window === "undefined" || isRedirectingToLogin) return;
	isRedirectingToLogin = true;
	window.location.reload();
}

export class ApiError extends Error {
	status: number;
	body: Record<string, unknown>;

	constructor(status: number, body: Record<string, unknown>) {
		super((body.error as string) || `Request failed: ${status}`);
		this.name = "ApiError";
		this.status = status;
		this.body = body;
	}
}

async function request<T>(
	url: string,
	options: RequestInit = {},
): Promise<T> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

	// Combine caller signal (e.g. TanStack Query abort) with our timeout signal
	const signal = options.signal
		? AbortSignal.any([options.signal, controller.signal])
		: controller.signal;

	try {
		const res = await fetch(url, {
			...options,
			signal,
			credentials: options.credentials ?? "same-origin",
			headers: {
				"Content-Type": "application/json",
				"X-Requested-With": "XMLHttpRequest",
				...(options.headers as Record<string, string>),
			},
		});

		if (res.status === 401) {
			redirectToAccessLogin();
		}

		if (!res.ok) {
			const body = await res.json().catch(() => ({}));
			throw new ApiError(res.status, body as Record<string, unknown>);
		}

		if (res.status === 204) return undefined as T;

		const contentType = res.headers.get("content-type") ?? "";
		if (contentType.includes("application/json")) {
			return res.json() as Promise<T>;
		}
		return res.blob() as unknown as T;
	} finally {
		clearTimeout(timeout);
	}
}

function get<T>(url: string, opts?: { params?: Record<string, string>; responseType?: string; signal?: AbortSignal }) {
	const query = opts?.params ? `?${new URLSearchParams(opts.params)}` : "";
	return request<T>(`${url}${query}`, {
		method: "GET",
		signal: opts?.signal,
		...(opts?.responseType === "blob" ? { headers: { Accept: "*/*" } } : {}),
	});
}

function post<T>(url: string, body?: unknown, opts?: { signal?: AbortSignal }) {
	return request<T>(url, {
		method: "POST",
		signal: opts?.signal,
		body: body != null ? JSON.stringify(body) : undefined,
	});
}

function put<T>(url: string, body?: unknown) {
	return request<T>(url, {
		method: "PUT",
		body: body != null ? JSON.stringify(body) : undefined,
	});
}

function del<T>(url: string) {
	return request<T>(url, { method: "DELETE" });
}

// ---------- Typed response shapes ----------

interface EmailListResponse {
	emails: Email[];
	totalCount: number;
}

// ---------- API client ----------

const api = {
	// Unified V2 Inbox
	getInboxConfig: () =>
		get<{ configuredAddresses: string[] }>("/api/v2/config"),
	getPushConfig: () =>
		get<{ configured: boolean; publicKey: string | null }>("/api/v2/push/config"),
	subscribeToPush: (subscription: {
		endpoint: string;
		expirationTime: number | null;
		keys: { p256dh: string; auth: string };
	}) => post<{ subscribed: true }>("/api/v2/push/subscriptions", subscription),
	unsubscribeFromPush: (endpoint: string) =>
		post<{ subscribed: false; removed: boolean }>("/api/v2/push/unsubscribe", { endpoint }),
	listInboxAddresses: () => get<InboxAddress[]>("/api/v2/addresses"),
	createInboxAddress: (input: {
		email: string;
		displayName?: string;
		signature?: string;
		makePrimary?: boolean;
	}) => post<InboxAddress>("/api/v2/addresses", input),
	updateInboxAddress: (email: string, input: {
		displayName?: string;
		signature?: string;
		makePrimary?: boolean;
	}) => put<InboxAddress>(`/api/v2/addresses/${encodeURIComponent(email)}`, input),
	deactivateInboxAddress: (email: string) =>
		del<InboxAddress>(`/api/v2/addresses/${encodeURIComponent(email)}`),
	getInboxNavigation: () =>
		get<InboxNavigationCounts>("/api/v2/navigation"),
	listConversations: (params: Record<string, string>, signal?: AbortSignal) =>
		get<{ conversations: InboxConversation[]; totalCount: number }>("/api/v2/conversations", { params, signal }),
	getConversation: (id: string, signal?: AbortSignal) =>
		get<InboxConversationDetail>(`/api/v2/conversations/${id}`, { signal }),
	markConversationRead: (id: string, read = true) =>
		post<{ read: boolean }>(`/api/v2/conversations/${id}/read`, { read }),
	setConversationState: (id: string, state: ConversationState) =>
		post<{ state: ConversationState }>(`/api/v2/conversations/${id}/state`, { state }),
	setConversationFollowUp: (id: string, followUp: boolean) =>
		post<{ followUp: boolean }>(`/api/v2/conversations/${id}/follow-up`, { followUp }),
	bulkUpdateConversations: (input:
		| { action: "state"; ids: string[]; state: ConversationState }
		| { action: "read"; ids: string[]; read: boolean }
		| { action: "delete"; ids: string[] },
	) => post<{ updated?: number; deleted?: number }>("/api/v2/conversations/bulk", input),
	deleteConversationPermanently: (id: string) =>
		del<void>(`/api/v2/conversations/${id}`),
	sendInboxMessage: (input: SendInboxMessageInput) =>
		post<{ messageId: string; conversationId: string }>("/api/v2/send", input),
	listInboxDrafts: () => get<InboxDraft[]>("/api/v2/drafts"),
	getInboxDraft: (id: string, signal?: AbortSignal) =>
		get<InboxDraft>(`/api/v2/drafts/${id}`, { signal }),
	saveInboxDraft: (input: SaveInboxDraftInput) =>
		post<InboxDraft>("/api/v2/drafts", input),
	deleteInboxDraft: (id: string) => del<void>(`/api/v2/drafts/${id}`),
	listInboxCorrespondents: () => get<InboxCorrespondent[]>("/api/v2/correspondents"),
	listInboxFolders: () => get<InboxFolder[]>("/api/v2/folders"),
	inboxAttachmentUrl: (id: string) => `/api/v2/attachments/${encodeURIComponent(id)}`,
	inboxMessageSourceUrl: (id: string) => `/api/v2/messages/${encodeURIComponent(id)}/source`,

	// Config
	getConfig: () =>
		get<{ domains: string[]; emailAddresses: string[] }>("/api/v1/config"),

	// Mailboxes
	listMailboxes: () => get<Mailbox[]>("/api/v1/mailboxes"),
	createMailbox: (email: string, name: string, settings?: unknown) =>
		post<Mailbox>("/api/v1/mailboxes", { email, name, settings }),
	getMailbox: (mailboxId: string) =>
		get<Mailbox>(`/api/v1/mailboxes/${mailboxId}`),
	updateMailbox: (mailboxId: string, settings: unknown) =>
		put<Mailbox>(`/api/v1/mailboxes/${mailboxId}`, { settings }),
	deleteMailbox: (mailboxId: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}`),

	// Emails
	listEmails: (mailboxId: string, params: Record<string, string>, opts?: { signal?: AbortSignal }) =>
		get<EmailListResponse | Email[]>(`/api/v1/mailboxes/${mailboxId}/emails`, { params, signal: opts?.signal }),
	sendEmail: (mailboxId: string, email: unknown) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/emails`, email),
	getEmail: (mailboxId: string, id: string, opts?: { signal?: AbortSignal }) =>
		get<Email>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`, { signal: opts?.signal }),
	updateEmail: (mailboxId: string, id: string, data: unknown) =>
		put<Email>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`, data),
	deleteEmail: (mailboxId: string, id: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}/emails/${id}`),
	moveEmail: (mailboxId: string, id: string, folderId: string) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/emails/${id}/move`, { folderId }),
	getThread: (mailboxId: string, threadId: string, opts?: { signal?: AbortSignal }) =>
		get<Email[]>(`/api/v1/mailboxes/${mailboxId}/threads/${threadId}`, { signal: opts?.signal }),
	markThreadRead: (mailboxId: string, threadId: string) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/threads/${threadId}/read`),
	getAttachment: (mailboxId: string, emailId: string, attachmentId: string) =>
		get<Blob>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/attachments/${attachmentId}`, { responseType: "blob" }),
	saveDraft: (
		mailboxId: string,
		draft: {
			to?: string;
			cc?: string;
			bcc?: string;
			subject?: string;
			body: string;
			in_reply_to?: string;
			thread_id?: string;
			draft_id?: string;
		},
	) => post<{ draft_id: string }>(`/api/v1/mailboxes/${mailboxId}/drafts`, draft),
	replyToEmail: (mailboxId: string, emailId: string, email: unknown) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/reply`, email),
	forwardEmail: (mailboxId: string, emailId: string, email: unknown) =>
		post<void>(`/api/v1/mailboxes/${mailboxId}/emails/${emailId}/forward`, email),

	// Folders
	listFolders: (mailboxId: string) =>
		get<Folder[]>(`/api/v1/mailboxes/${mailboxId}/folders`),
	createFolder: (mailboxId: string, name: string) =>
		post<Folder>(`/api/v1/mailboxes/${mailboxId}/folders`, { name }),
	updateFolder: (mailboxId: string, id: string, name: string) =>
		put<Folder>(`/api/v1/mailboxes/${mailboxId}/folders/${id}`, { name }),
	deleteFolder: (mailboxId: string, id: string) =>
		del<void>(`/api/v1/mailboxes/${mailboxId}/folders/${id}`),

	// Search
	searchEmails: (mailboxId: string, params: Record<string, string>) =>
		get<EmailListResponse | Email[]>(`/api/v1/mailboxes/${mailboxId}/search`, { params }),
};

export default api;
