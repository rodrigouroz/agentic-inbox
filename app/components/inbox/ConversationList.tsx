import { ArrowsClockwiseIcon, StarIcon } from "@phosphor-icons/react";
import type { InboxView } from "~/queries/inbox";
import type { InboxConversation } from "~/types";
import {
	displayAddress,
	formatConversationDate,
	messageSnippet,
} from "./format";

const viewTitles: Record<InboxView, string> = {
	inbox: "Inbox",
	starred: "Starred",
	sent: "Sent",
	drafts: "Drafts",
	archive: "Archive",
	spam: "Spam",
	trash: "Trash",
};

export function ConversationList({
	view,
	conversations,
	selectedId,
	isLoading,
	isRefreshing,
	onRefresh,
	onSelect,
	onToggleFollowUp,
}: {
	view: InboxView;
	conversations: InboxConversation[];
	selectedId: string | null;
	isLoading: boolean;
	isRefreshing: boolean;
	onRefresh: () => void;
	onSelect: (id: string) => void;
	onToggleFollowUp: (conversation: InboxConversation) => void;
}) {
	return (
		<section className="flex h-full min-w-0 flex-col bg-kumo-base" aria-label={viewTitles[view]}>
			<header className="hidden min-h-16 items-center justify-between border-b border-kumo-line px-5 md:flex">
				<div>
					<h1 className="text-xl font-semibold text-kumo-default">{viewTitles[view]}</h1>
					{conversations.length > 0 && (
						<p className="mt-0.5 text-xs text-kumo-subtle">
							{conversations.length} conversation{conversations.length === 1 ? "" : "s"}
						</p>
					)}
				</div>
				<button
					type="button"
					onClick={onRefresh}
					disabled={isRefreshing}
					aria-label="Refresh inbox"
					className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default disabled:opacity-50"
				>
					<ArrowsClockwiseIcon size={19} className={isRefreshing ? "animate-spin" : ""} />
				</button>
			</header>

			<div className="flex-1 overflow-y-auto">
				{isLoading ? (
					<div className="space-y-3 p-4" aria-label="Loading conversations">
						{Array.from({ length: 5 }).map((_, index) => (
							<div key={index} className="h-20 animate-pulse rounded-lg bg-kumo-fill" />
						))}
					</div>
				) : conversations.length === 0 ? (
					<div className="grid h-full place-items-center px-8 text-center">
						<div>
							<h2 className="text-base font-semibold text-kumo-default">Nothing here</h2>
							<p className="mt-1 max-w-xs text-sm text-kumo-subtle">
								{view === "inbox"
									? "New messages to hello@rodrigouroz.com will appear here."
									: `No conversations in ${viewTitles[view].toLowerCase()}.`}
							</p>
						</div>
					</div>
				) : (
					<ul className="divide-y divide-kumo-line">
						{conversations.map((conversation) => {
							const unread = conversation.unreadCount > 0;
							return (
								<li key={conversation.id}>
									<div
										className={`group flex min-h-24 items-start gap-3 px-4 py-3 transition-colors ${
											selectedId === conversation.id ? "bg-kumo-tint" : "hover:bg-kumo-tint"
										}`}
									>
										<button
											type="button"
											onClick={() => onSelect(conversation.id)}
											className="min-w-0 flex-1 text-left"
										>
											<div className="flex items-center gap-2">
												<span className={`truncate text-sm ${unread ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>
													{displayAddress(conversation.latestSender)}
												</span>
												{conversation.messageCount > 1 && (
													<span className="text-xs text-kumo-subtle">{conversation.messageCount}</span>
												)}
												<span className="ml-auto shrink-0 text-xs text-kumo-subtle">
													{formatConversationDate(conversation.lastMessageAt)}
												</span>
											</div>
											<div className={`mt-1 truncate text-sm ${unread ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>
												{conversation.subject || "(no subject)"}
											</div>
											<p className="mt-1 line-clamp-1 text-xs text-kumo-subtle">
												{messageSnippet(conversation.snippet)}
											</p>
										</button>
										<button
											type="button"
											onClick={() => onToggleFollowUp(conversation)}
											aria-label={conversation.followUp ? "Remove star" : "Star conversation"}
											className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:text-kumo-default"
										>
											<StarIcon size={18} weight={conversation.followUp ? "fill" : "regular"} />
										</button>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</div>
		</section>
	);
}
