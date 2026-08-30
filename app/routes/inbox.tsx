import { ListIcon, PencilSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useDeferredValue, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ComposeMessage, type ComposeMode } from "~/components/inbox/ComposeMessage";
import { ConversationList } from "~/components/inbox/ConversationList";
import { ConversationReader } from "~/components/inbox/ConversationReader";
import { InboxSettingsDialog } from "~/components/inbox/InboxSettingsDialog";
import { InboxSidebar } from "~/components/inbox/InboxSidebar";
import {
	type InboxView,
	useBulkUpdateConversations,
	useConversation,
	useConversations,
	useDeleteConversationPermanently,
	useDeleteInboxDraft,
	useInboxAddresses,
	useInboxCorrespondents,
	useInboxDrafts,
	useInboxFolders,
	useInboxNavigation,
	useMarkConversationRead,
	useSaveInboxDraft,
	useSendInboxMessage,
	useSetConversationFollowUp,
	useSetConversationState,
} from "~/queries/inbox";
import type { InboxDraft } from "~/types";

const views = new Set<InboxView>([
	"inbox",
	"unread",
	"starred",
	"sent",
	"drafts",
	"archive",
	"spam",
	"trash",
]);

export function meta() {
	return [{ title: "Inbox · Rodrigo Uroz" }];
}

interface ComposeState {
	mode: ComposeMode;
	draft?: InboxDraft;
}

export default function InboxRoute() {
	const params = useParams<{ view?: string }>();
	const folderId = params.view?.startsWith("folder-")
		? params.view.slice("folder-".length)
		: undefined;
	const view = !folderId && views.has(params.view as InboxView)
		? (params.view as InboxView)
		: "inbox";
	const [searchParams, setSearchParams] = useSearchParams();
	const selectedId = searchParams.get("conversation");
	const selectedMessageId = searchParams.get("message") ?? undefined;
	const searchQuery = searchParams.get("q") ?? "";
	const deferredSearchQuery = useDeferredValue(searchQuery);
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [composeState, setComposeState] = useState<ComposeState>();
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

	const addressesQuery = useInboxAddresses();
	const foldersQuery = useInboxFolders();
	const navigationQuery = useInboxNavigation();
	const conversationsQuery = useConversations(view, deferredSearchQuery, folderId);
	const draftsQuery = useInboxDrafts();
	const correspondentsQuery = useInboxCorrespondents();
	const conversationQuery = useConversation(selectedId ?? undefined, selectedMessageId);
	const markRead = useMarkConversationRead();
	const setState = useSetConversationState();
	const setFollowUp = useSetConversationFollowUp();
	const bulkUpdate = useBulkUpdateConversations();
	const deleteConversation = useDeleteConversationPermanently();
	const sendMessage = useSendInboxMessage();
	const saveDraft = useSaveInboxDraft();
	const deleteDraft = useDeleteInboxDraft();

	useEffect(() => {
		const conversation = conversationQuery.data;
		if (conversation && conversation.unreadCount > 0 && !markRead.isPending) {
			markRead.mutate({ id: conversation.id, read: true });
		}
	}, [conversationQuery.data?.id, conversationQuery.data?.unreadCount]); // eslint-disable-line react-hooks/exhaustive-deps

	useEffect(() => {
		setSelectedIds(new Set());
	}, [view, folderId, deferredSearchQuery]);

	const selectConversation = (id: string | null) => {
		setSearchParams((current) => {
			const next = new URLSearchParams(current);
			next.delete("message");
			if (id) next.set("conversation", id);
			else next.delete("conversation");
			return next;
		});
	};

	const changeSearch = (query: string) => {
		setSearchParams((current) => {
			const next = new URLSearchParams(current);
			if (query) next.set("q", query);
			else next.delete("q");
			next.delete("conversation");
			next.delete("message");
			return next;
		}, { replace: true });
	};

	const closeConversationAfterMove = (state: "inbox" | "archive" | "spam" | "trash") => {
		if (!selectedId) return;
		setState.mutate({ id: selectedId, state });
		selectConversation(null);
	};

	const conversations = conversationsQuery.data?.conversations ?? [];
	const activeConversation = conversationQuery.data;
	const activeFolder = foldersQuery.data?.find((folder) => folder.id === folderId);
	const viewTitle = activeFolder?.name
		?? (folderId ? "Folder" : view.charAt(0).toUpperCase() + view.slice(1));
	const primaryAddress = addressesQuery.data?.find((address) => address.primary)?.email
		?? addressesQuery.data?.find((address) => address.active)?.email;
	const error = addressesQuery.error ?? foldersQuery.error ?? navigationQuery.error ?? conversationsQuery.error ?? draftsQuery.error ?? conversationQuery.error;

	const runBulkState = async (state: "inbox" | "archive" | "spam" | "trash") => {
		await bulkUpdate.mutateAsync({ action: "state", ids: [...selectedIds], state });
		setSelectedIds(new Set());
		if (selectedId && selectedIds.has(selectedId)) selectConversation(null);
	};

	const runBulkRead = async (read: boolean) => {
		await bulkUpdate.mutateAsync({ action: "read", ids: [...selectedIds], read });
		setSelectedIds(new Set());
	};

	const runBulkDelete = async () => {
		if (!window.confirm(`Delete ${selectedIds.size} conversation${selectedIds.size === 1 ? "" : "s"} forever? This cannot be undone.`)) return;
		await bulkUpdate.mutateAsync({ action: "delete", ids: [...selectedIds] });
		if (selectedId && selectedIds.has(selectedId)) selectConversation(null);
		setSelectedIds(new Set());
	};

	return (
		<div className="h-svh overflow-hidden bg-kumo-base text-kumo-default">
			{error && <div role="alert" className="fixed inset-x-0 top-0 z-[60] bg-red-600 px-4 py-2 text-center text-sm text-white">{error instanceof Error ? error.message : "The inbox could not be loaded."}</div>}

			<div className="flex h-full">
				<div className="hidden md:block">
					<InboxSidebar counts={navigationQuery.data} folders={foldersQuery.data ?? []} address={primaryAddress} composeDisabled={!primaryAddress} onCompose={() => setComposeState({ mode: "new" })} onSettings={() => setSettingsOpen(true)} />
				</div>

				{sidebarOpen && (
					<div className="fixed inset-0 z-40 flex md:hidden">
						<button type="button" aria-label="Close navigation" className="absolute inset-0 bg-black/35" onClick={() => setSidebarOpen(false)} />
						<div className="relative z-10 h-full">
							<InboxSidebar counts={navigationQuery.data} folders={foldersQuery.data ?? []} address={primaryAddress} composeDisabled={!primaryAddress} onCompose={() => { setComposeState({ mode: "new" }); setSidebarOpen(false); }} onSettings={() => { setSettingsOpen(true); setSidebarOpen(false); }} onNavigate={() => setSidebarOpen(false)} />
						</div>
						<button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" className="relative z-10 m-3 grid h-11 w-11 place-items-center rounded-full bg-kumo-base text-kumo-default shadow"><XIcon size={20} /></button>
					</div>
				)}

				<div className={`min-w-0 flex-1 ${selectedId ? "hidden md:block md:max-w-[440px]" : "block md:max-w-[440px]"} md:border-r md:border-kumo-line`}>
					<div className="flex min-h-14 items-center justify-between border-b border-kumo-line px-3 md:hidden">
						<button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open navigation" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle"><ListIcon size={22} /></button>
						<strong className="text-base">{viewTitle}</strong>
						<button type="button" onClick={() => setComposeState({ mode: "new" })} disabled={!primaryAddress} aria-label="Compose" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-brand disabled:opacity-50"><PencilSimpleIcon size={22} /></button>
					</div>
					<div className="h-[calc(100%-3.5rem)] md:h-full">
						<ConversationList
							view={view}
							title={activeFolder?.name}
							conversations={conversations}
							drafts={draftsQuery.data ?? []}
							totalCount={conversationsQuery.data?.totalCount ?? conversations.length}
							selectedId={selectedId}
							selectedIds={selectedIds}
							searchQuery={searchQuery}
							isLoading={view === "drafts" ? draftsQuery.isLoading : conversationsQuery.isLoading}
							isRefreshing={view === "drafts" ? draftsQuery.isFetching : conversationsQuery.isFetching}
							onRefresh={() => view === "drafts" ? void draftsQuery.refetch() : void conversationsQuery.refetch()}
							onSearchChange={changeSearch}
							onSelect={selectConversation}
							onSelectDraft={(draft) => setComposeState({ mode: "draft", draft })}
							onDeleteDraft={(draft) => { if (window.confirm(`Delete draft “${draft.subject || "(no subject)"}”?`)) void deleteDraft.mutateAsync(draft.id); }}
							onToggleSelection={(id) => setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; })}
							onToggleSelectAll={() => setSelectedIds((current) => conversations.every((item) => current.has(item.id)) ? new Set() : new Set(conversations.map((item) => item.id)))}
							onBulkState={(state) => void runBulkState(state)}
							onBulkRead={(read) => void runBulkRead(read)}
							onBulkDelete={() => void runBulkDelete()}
							onToggleFollowUp={(conversation) => setFollowUp.mutate({ id: conversation.id, followUp: !conversation.followUp })}
						/>
					</div>
				</div>

				<div className={`${selectedId ? "block" : "hidden md:block"} min-w-0 flex-1`}>
					<ConversationReader
						conversation={activeConversation}
						isLoading={conversationQuery.isLoading}
						onBack={() => selectConversation(null)}
						onCompose={(mode) => setComposeState({ mode })}
						onToggleFollowUp={() => activeConversation && setFollowUp.mutate({ id: activeConversation.id, followUp: !activeConversation.followUp })}
						onMarkUnread={() => { if (activeConversation) { markRead.mutate({ id: activeConversation.id, read: false }); selectConversation(null); } }}
						onStateChange={closeConversationAfterMove}
						onDeleteForever={async () => { if (!activeConversation) return; await deleteConversation.mutateAsync({ id: activeConversation.id }); selectConversation(null); }}
					/>
				</div>
			</div>

			<InboxSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} addresses={addressesQuery.data ?? []} />

			{composeState && (
				<ComposeMessage
					key={`${composeState.mode}-${composeState.draft?.id ?? activeConversation?.id ?? "new"}`}
					mode={composeState.mode}
					addresses={addressesQuery.data ?? []}
					correspondents={correspondentsQuery.data ?? []}
					conversation={composeState.mode === "new" || composeState.mode === "draft" ? undefined : activeConversation}
					draft={composeState.draft}
					onClose={() => setComposeState(undefined)}
					onSaveDraft={(input) => saveDraft.mutateAsync(input)}
					onDeleteDraft={(id) => deleteDraft.mutateAsync(id)}
					onSend={async (input) => {
						const result = await sendMessage.mutateAsync(input);
						selectConversation(result.conversationId);
					}}
				/>
			)}
		</div>
	);
}
