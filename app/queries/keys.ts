// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/** Centralised query key factories for cache invalidation. */
export const queryKeys = {
	mailboxes: {
		all: ["mailboxes"] as const,
		detail: (id: string) => ["mailboxes", id] as const,
	},
	emails: {
		list: (mailboxId: string, params: Record<string, string>) =>
			["emails", mailboxId, params] as const,
		detail: (mailboxId: string, emailId: string) =>
			["emails", mailboxId, emailId] as const,
		thread: (mailboxId: string, threadId: string) =>
			["emails", mailboxId, "thread", threadId] as const,
	},
	folders: {
		list: (mailboxId: string) => ["folders", mailboxId] as const,
	},
	search: {
		results: (mailboxId: string, query: string, page: number) =>
			["search", mailboxId, query, page] as const,
	},
	config: ["config"] as const,
	inbox: {
		addresses: ["inbox", "addresses"] as const,
		navigation: ["inbox", "navigation"] as const,
		conversations: (view: string, query = "") => ["inbox", "conversations", view, query] as const,
		conversation: (id: string, freshnessToken?: string) =>
			["inbox", "conversation", id, freshnessToken] as const,
		drafts: ["inbox", "drafts"] as const,
		correspondents: ["inbox", "correspondents"] as const,
		folders: ["inbox", "folders"] as const,
	},
};
