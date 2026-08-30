import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseSearchQuery } from "~/lib/search-parser";
import api from "~/services/api";
import type { ConversationState, SaveInboxDraftInput } from "~/types";
import { queryKeys } from "./keys";

export type InboxView =
	| "inbox"
	| "unread"
	| "starred"
	| "sent"
	| "drafts"
	| "archive"
	| "spam"
	| "trash";

function conversationParams(
	view: InboxView,
	folderId?: string,
): Record<string, string> {
	if (view === "unread") return { state: "inbox", unread: "true", limit: "100" };
	if (view === "starred") return { followUp: "true", limit: "100" };
	if (view === "sent") return { sent: "true", limit: "100" };
	if (view === "inbox") {
		return { state: "inbox", folderId: folderId ?? "none", limit: "100" };
	}
	if (["archive", "spam", "trash"].includes(view)) {
		return { state: view, limit: "100" };
	}
	return { state: "inbox", limit: "0" };
}

function searchParams(query: string): Record<string, string> {
	if (!query.trim()) return {};
	const parsed = parseSearchQuery(query);
	return {
		...(parsed.query ? { query: parsed.query } : {}),
		...(parsed.from ? { from: parsed.from } : {}),
		...(parsed.to ? { to: parsed.to } : {}),
		...(parsed.subject ? { subject: parsed.subject } : {}),
		...(parsed.folder && ["inbox", "archive", "spam", "trash"].includes(parsed.folder)
			? { state: parsed.folder }
			: {}),
		...(parsed.is_read !== undefined ? { unread: String(!parsed.is_read) } : {}),
		...(parsed.is_starred !== undefined ? { followUp: String(parsed.is_starred) } : {}),
		...(parsed.folder === "sent" ? { sent: "true" } : {}),
		...(parsed.has_attachment ? { hasAttachment: "true" } : {}),
		...(parsed.date_start ? { dateStart: parsed.date_start } : {}),
		...(parsed.date_end ? { dateEnd: parsed.date_end } : {}),
	};
}

export function useInboxAddresses() {
	return useQuery({
		queryKey: queryKeys.inbox.addresses,
		queryFn: api.listInboxAddresses,
	});
}

export function useInboxConfig() {
	return useQuery({
		queryKey: ["inbox", "config"],
		queryFn: api.getInboxConfig,
		staleTime: Infinity,
	});
}

export function useCreateInboxAddress() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: api.createInboxAddress,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: queryKeys.inbox.addresses });
		},
	});
}

export function useUpdateInboxAddress() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ email, ...input }: { email: string; displayName?: string; signature?: string; makePrimary?: boolean }) =>
			api.updateInboxAddress(email, input),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: queryKeys.inbox.addresses });
		},
	});
}

export function useDeactivateInboxAddress() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: api.deactivateInboxAddress,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: queryKeys.inbox.addresses });
		},
	});
}

export function useInboxNavigation() {
	return useQuery({
		queryKey: queryKeys.inbox.navigation,
		queryFn: api.getInboxNavigation,
	});
}

export function useInboxFolders() {
	return useQuery({
		queryKey: queryKeys.inbox.folders,
		queryFn: api.listInboxFolders,
	});
}

export function useConversations(
	view: InboxView,
	query = "",
	folderId?: string,
) {
	const params = { ...conversationParams(view, folderId), ...searchParams(query) };
	return useQuery({
		queryKey: queryKeys.inbox.conversations(
			folderId ? `folder:${folderId}` : view,
			query,
		),
		queryFn: ({ signal }) => api.listConversations(params, signal),
		enabled: view !== "drafts",
	});
}

export function useInboxDrafts() {
	return useQuery({
		queryKey: queryKeys.inbox.drafts,
		queryFn: api.listInboxDrafts,
	});
}

export function useInboxCorrespondents() {
	return useQuery({
		queryKey: queryKeys.inbox.correspondents,
		queryFn: api.listInboxCorrespondents,
		staleTime: 60_000,
	});
}

export function useConversation(id?: string, freshnessToken?: string) {
	return useQuery({
		queryKey: queryKeys.inbox.conversation(id ?? "", freshnessToken),
		queryFn: ({ signal }) => api.getConversation(id!, signal),
		enabled: Boolean(id),
	});
}

function useConversationMutation<T>(
	mutationFn: (input: T) => Promise<unknown>,
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn,
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["inbox", "conversations"] }),
				queryClient.invalidateQueries({ queryKey: ["inbox", "conversation"] }),
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.navigation }),
			]);
		},
	});
}

export function useMarkConversationRead() {
	return useConversationMutation(({ id, read }: { id: string; read: boolean }) =>
		api.markConversationRead(id, read),
	);
}

export function useSetConversationState() {
	return useConversationMutation(
		({ id, state }: { id: string; state: ConversationState }) =>
			api.setConversationState(id, state),
	);
}

export function useSetConversationFollowUp() {
	return useConversationMutation(
		({ id, followUp }: { id: string; followUp: boolean }) =>
			api.setConversationFollowUp(id, followUp),
	);
}

export function useBulkUpdateConversations() {
	return useConversationMutation(api.bulkUpdateConversations);
}

export function useDeleteConversationPermanently() {
	return useConversationMutation(({ id }: { id: string }) => api.deleteConversationPermanently(id));
}

export function useSendInboxMessage() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: api.sendInboxMessage,
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["inbox", "conversations"] }),
				queryClient.invalidateQueries({ queryKey: ["inbox", "conversation"] }),
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.navigation }),
			]);
		},
	});
}

export function useSaveInboxDraft() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: SaveInboxDraftInput) => api.saveInboxDraft(input),
		scope: { id: "inbox-draft-autosave" },
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.drafts }),
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.navigation }),
			]);
		},
	});
}

export function useDeleteInboxDraft() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: api.deleteInboxDraft,
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.drafts }),
				queryClient.invalidateQueries({ queryKey: queryKeys.inbox.navigation }),
			]);
		},
	});
}
