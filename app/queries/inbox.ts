import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "~/services/api";
import type { ConversationState } from "~/types";
import { queryKeys } from "./keys";

export type InboxView =
	| "inbox"
	| "starred"
	| "sent"
	| "drafts"
	| "archive"
	| "spam"
	| "trash";

function conversationParams(view: InboxView): Record<string, string> {
	if (view === "starred") return { followUp: "true", limit: "100" };
	if (view === "sent") return { sent: "true", limit: "100" };
	if (["inbox", "archive", "spam", "trash"].includes(view)) {
		return { state: view, limit: "100" };
	}
	return { state: "inbox", limit: "0" };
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

export function useInboxNavigation() {
	return useQuery({
		queryKey: queryKeys.inbox.navigation,
		queryFn: api.getInboxNavigation,
	});
}

export function useConversations(view: InboxView) {
	return useQuery({
		queryKey: queryKeys.inbox.conversations(view),
		queryFn: ({ signal }) => api.listConversations(conversationParams(view), signal),
	});
}

export function useConversation(id?: string) {
	return useQuery({
		queryKey: queryKeys.inbox.conversation(id ?? ""),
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
