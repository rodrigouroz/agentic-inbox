import { ListIcon, PencilSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ComposeMessage } from "~/components/inbox/ComposeMessage";
import { ConversationList } from "~/components/inbox/ConversationList";
import { ConversationReader } from "~/components/inbox/ConversationReader";
import { InboxSidebar } from "~/components/inbox/InboxSidebar";
import {
	type InboxView,
	useConversation,
	useConversations,
	useInboxAddresses,
	useInboxNavigation,
	useMarkConversationRead,
	useSendInboxMessage,
	useSetConversationFollowUp,
	useSetConversationState,
} from "~/queries/inbox";

const views = new Set<InboxView>([
	"inbox",
	"starred",
	"sent",
	"archive",
	"spam",
	"trash",
]);

export function meta() {
	return [{ title: "Inbox · Rodrigo Uroz" }];
}

export default function InboxRoute() {
	const params = useParams<{ view?: string }>();
	const view = views.has(params.view as InboxView) ? (params.view as InboxView) : "inbox";
	const [searchParams, setSearchParams] = useSearchParams();
	const selectedId = searchParams.get("conversation");
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const [composeMode, setComposeMode] = useState<"new" | "reply" | null>(null);

	const addressesQuery = useInboxAddresses();
	const navigationQuery = useInboxNavigation();
	const conversationsQuery = useConversations(view);
	const conversationQuery = useConversation(selectedId ?? undefined);
	const markRead = useMarkConversationRead();
	const setState = useSetConversationState();
	const setFollowUp = useSetConversationFollowUp();
	const sendMessage = useSendInboxMessage();

	useEffect(() => {
		const conversation = conversationQuery.data;
		if (conversation && conversation.unreadCount > 0 && !markRead.isPending) {
			markRead.mutate({ id: conversation.id, read: true });
		}
	}, [conversationQuery.data?.id, conversationQuery.data?.unreadCount]); // eslint-disable-line react-hooks/exhaustive-deps

	const selectConversation = (id: string | null) => {
		setSearchParams((current) => {
			const next = new URLSearchParams(current);
			if (id) next.set("conversation", id);
			else next.delete("conversation");
			return next;
		});
	};

	const closeConversationAfterMove = (state: "inbox" | "archive" | "spam" | "trash") => {
		if (!selectedId) return;
		setState.mutate({ id: selectedId, state });
		if (view !== state && !(view === "starred" || view === "sent")) {
			selectConversation(null);
		}
	};

	const activeConversation = conversationQuery.data;
	const error = addressesQuery.error ?? navigationQuery.error ?? conversationsQuery.error ?? conversationQuery.error;

	return (
		<div className="h-svh overflow-hidden bg-kumo-base text-kumo-default">
			{error && (
				<div role="alert" className="fixed inset-x-0 top-0 z-[60] bg-red-600 px-4 py-2 text-center text-sm text-white">
					{error instanceof Error ? error.message : "The inbox could not be loaded."}
				</div>
			)}

			<div className="flex h-full">
				<div className="hidden md:block">
					<InboxSidebar counts={navigationQuery.data} onCompose={() => setComposeMode("new")} />
				</div>

				{sidebarOpen && (
					<div className="fixed inset-0 z-40 flex md:hidden">
						<button type="button" aria-label="Close navigation" className="absolute inset-0 bg-black/35" onClick={() => setSidebarOpen(false)} />
						<div className="relative z-10 h-full">
							<InboxSidebar counts={navigationQuery.data} onCompose={() => { setComposeMode("new"); setSidebarOpen(false); }} onNavigate={() => setSidebarOpen(false)} />
						</div>
						<button type="button" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" className="relative z-10 m-3 grid h-11 w-11 place-items-center rounded-full bg-kumo-base text-kumo-default shadow">
							<XIcon size={20} />
						</button>
					</div>
				)}

				<div className={`min-w-0 flex-1 ${selectedId ? "hidden md:block md:max-w-[420px]" : "block md:max-w-[420px]"} md:border-r md:border-kumo-line`}>
					<div className="flex min-h-14 items-center justify-between border-b border-kumo-line px-3 md:hidden">
						<button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open navigation" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle">
							<ListIcon size={22} />
						</button>
						<strong className="text-base">{view.charAt(0).toUpperCase() + view.slice(1)}</strong>
						<button type="button" onClick={() => setComposeMode("new")} aria-label="Compose" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-brand">
							<PencilSimpleIcon size={22} />
						</button>
					</div>
					<div className="h-[calc(100%-3.5rem)] md:h-full">
						<ConversationList
							view={view}
							conversations={conversationsQuery.data ?? []}
							selectedId={selectedId}
							isLoading={conversationsQuery.isLoading}
							isRefreshing={conversationsQuery.isFetching}
							onRefresh={() => conversationsQuery.refetch()}
							onSelect={selectConversation}
							onToggleFollowUp={(conversation) => setFollowUp.mutate({ id: conversation.id, followUp: !conversation.followUp })}
						/>
					</div>
				</div>

				<div className={`${selectedId ? "block" : "hidden md:block"} min-w-0 flex-1`}>
					<ConversationReader
						conversation={activeConversation}
						isLoading={conversationQuery.isLoading}
						onBack={() => selectConversation(null)}
						onReply={() => setComposeMode("reply")}
						onToggleFollowUp={() => activeConversation && setFollowUp.mutate({ id: activeConversation.id, followUp: !activeConversation.followUp })}
						onStateChange={closeConversationAfterMove}
					/>
				</div>
			</div>

			{composeMode && (
				<ComposeMessage
					key={`${composeMode}-${activeConversation?.id ?? "new"}`}
					addresses={addressesQuery.data ?? []}
					conversation={composeMode === "reply" ? activeConversation : undefined}
					onClose={() => setComposeMode(null)}
					onSend={async (input) => {
						const result = await sendMessage.mutateAsync(input);
						selectConversation(result.conversationId);
					}}
				/>
			)}
		</div>
	);
}
