import {
	ArchiveBoxIcon,
	ArrowsClockwiseIcon,
	EnvelopeIcon,
	EnvelopeOpenIcon,
	MagnifyingGlassIcon,
	StarIcon,
	TrashIcon,
	TrayIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import type { InboxView } from "~/queries/inbox";
import type { InboxConversation, InboxDraft } from "~/types";
import { displayAddress, formatConversationDate, messageSnippet } from "./format";

const viewTitles: Record<InboxView, string> = {
	inbox: "Inbox",
	unread: "Unread",
	starred: "Starred",
	sent: "Sent",
	drafts: "Drafts",
	archive: "Archive",
	spam: "Spam",
	trash: "Trash",
};

function BulkAction({
	label,
	icon,
	onClick,
	destructive,
}: {
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
	destructive?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={`flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${destructive ? "text-red-600 hover:bg-red-50" : "text-kumo-strong hover:bg-kumo-tint"}`}
		>
			{icon}
			<span className="hidden xl:inline">{label}</span>
		</button>
	);
}

export function ConversationList({
	view,
	title,
	conversations,
	drafts,
	totalCount,
	selectedId,
	selectedIds,
	searchQuery,
	isLoading,
	isRefreshing,
	onRefresh,
	onSearchChange,
	onSelect,
	onSelectDraft,
	onDeleteDraft,
	onToggleSelection,
	onToggleSelectAll,
	onBulkState,
	onBulkRead,
	onBulkDelete,
	onToggleFollowUp,
}: {
	view: InboxView;
	title?: string;
	conversations: InboxConversation[];
	drafts: InboxDraft[];
	totalCount: number;
	selectedId: string | null;
	selectedIds: Set<string>;
	searchQuery: string;
	isLoading: boolean;
	isRefreshing: boolean;
	onRefresh: () => void;
	onSearchChange: (query: string) => void;
	onSelect: (id: string) => void;
	onSelectDraft: (draft: InboxDraft) => void;
	onDeleteDraft: (draft: InboxDraft) => void;
	onToggleSelection: (id: string) => void;
	onToggleSelectAll: () => void;
	onBulkState: (state: "inbox" | "archive" | "spam" | "trash") => void;
	onBulkRead: (read: boolean) => void;
	onBulkDelete: () => void;
	onToggleFollowUp: (conversation: InboxConversation) => void;
}) {
	const viewTitle = title ?? viewTitles[view];
	const itemsCount = view === "drafts" ? drafts.length : totalCount;
	const allSelected = conversations.length > 0 && conversations.every((item) => selectedIds.has(item.id));

	return (
		<section className="flex h-full min-w-0 flex-col bg-kumo-base" aria-label={viewTitle}>
			<header className="hidden min-h-16 items-center justify-between border-b border-kumo-line px-5 md:flex">
				<div>
					<h1 className="text-xl font-semibold text-kumo-default">{viewTitle}</h1>
					{itemsCount > 0 && <p className="mt-0.5 text-xs text-kumo-subtle">{itemsCount} item{itemsCount === 1 ? "" : "s"}</p>}
				</div>
				<button type="button" onClick={onRefresh} disabled={isRefreshing} aria-label="Refresh inbox" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default disabled:opacity-50">
					<ArrowsClockwiseIcon size={19} className={isRefreshing ? "animate-spin" : ""} />
				</button>
			</header>

			{view !== "drafts" && (
				<div className="border-b border-kumo-line p-3">
					<label className="flex min-h-11 items-center gap-2 rounded-lg border border-kumo-line bg-kumo-recessed px-3 text-kumo-subtle focus-within:ring-1 focus-within:ring-kumo-ring">
						<MagnifyingGlassIcon size={18} />
						<span className="sr-only">Search conversations</span>
						<input
							type="search"
							value={searchQuery}
							onChange={(event) => onSearchChange(event.target.value)}
							placeholder="Search mail"
							className="min-w-0 flex-1 bg-transparent text-sm text-kumo-default outline-none placeholder:text-kumo-subtle"
						/>
					</label>
				</div>
			)}

			{selectedIds.size > 0 && view !== "drafts" && (
				<div className="flex min-h-12 items-center gap-1 overflow-x-auto border-b border-kumo-line px-3">
					<span className="mr-1 shrink-0 text-xs font-semibold text-kumo-default">{selectedIds.size} selected</span>
					<BulkAction label="Read" icon={<EnvelopeOpenIcon size={17} />} onClick={() => onBulkRead(true)} />
					<BulkAction label="Unread" icon={<EnvelopeIcon size={17} />} onClick={() => onBulkRead(false)} />
					{view === "spam" || view === "trash" ? (
						<BulkAction label="Restore" icon={<TrayIcon size={17} />} onClick={() => onBulkState("inbox")} />
					) : (
						<>
							<BulkAction label="Archive" icon={<ArchiveBoxIcon size={17} />} onClick={() => onBulkState("archive")} />
							<BulkAction label="Spam" icon={<WarningCircleIcon size={17} />} onClick={() => onBulkState("spam")} />
							<BulkAction label="Trash" icon={<TrashIcon size={17} />} onClick={() => onBulkState("trash")} />
						</>
					)}
					{view === "trash" && <BulkAction label="Delete forever" icon={<TrashIcon size={17} />} onClick={onBulkDelete} destructive />}
				</div>
			)}

			<div className="flex-1 overflow-y-auto">
				{isLoading ? (
					<div className="space-y-3 p-4" aria-label="Loading conversations">
						{Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-20 animate-pulse rounded-lg bg-kumo-fill" />)}
					</div>
				) : view === "drafts" ? (
					drafts.length === 0 ? <EmptyView view={view} /> : (
						<ul className="divide-y divide-kumo-line">
							{drafts.map((draft) => (
								<li key={draft.id} className="flex items-start hover:bg-kumo-tint">
									<button type="button" onClick={() => onSelectDraft(draft)} className="block min-h-24 min-w-0 flex-1 px-4 py-3 text-left">
										<div className="flex items-center gap-2 text-sm">
											<span className="truncate font-semibold text-kumo-brand">Draft</span>
											<span className="truncate text-kumo-strong">{draft.to.join(", ") || "No recipients"}</span>
											<span className="ml-auto shrink-0 text-xs text-kumo-subtle">{formatConversationDate(draft.updatedAt)}</span>
										</div>
										<div className="mt-1 truncate text-sm font-medium text-kumo-default">{draft.subject || "(no subject)"}</div>
										<p className="mt-1 line-clamp-1 text-xs text-kumo-subtle">{messageSnippet(draft.textBody || draft.htmlBody)}</p>
									</button>
									<button type="button" onClick={() => onDeleteDraft(draft)} aria-label={`Delete draft ${draft.subject || "without subject"}`} className="m-2 grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-fill hover:text-red-600">
										<TrashIcon size={18} />
									</button>
								</li>
							))}
						</ul>
					)
				) : conversations.length === 0 ? <EmptyView view={view} title={title} searching={Boolean(searchQuery)} /> : (
					<ul className="divide-y divide-kumo-line">
						<li className="flex min-h-10 items-center px-4">
							<label className="flex min-h-10 items-center gap-2 text-xs text-kumo-subtle">
								<input type="checkbox" checked={allSelected} onChange={onToggleSelectAll} aria-label="Select all visible conversations" />
								Select all
							</label>
						</li>
						{conversations.map((conversation) => {
							const unread = conversation.unreadCount > 0;
							return (
								<li key={conversation.id}>
									<div className={`group flex min-h-24 items-start gap-2 px-3 py-3 transition-colors ${selectedId === conversation.id ? "bg-kumo-tint" : "hover:bg-kumo-tint"}`}>
										<label className="grid min-h-11 min-w-8 place-items-center">
											<input type="checkbox" checked={selectedIds.has(conversation.id)} onChange={() => onToggleSelection(conversation.id)} aria-label={`Select ${conversation.subject || "conversation"}`} />
										</label>
										<button type="button" onClick={() => onSelect(conversation.id)} className="min-w-0 flex-1 text-left">
											<div className="flex items-center gap-2">
												<span className={`truncate text-sm ${unread ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>{displayAddress(conversation.latestSender)}</span>
												{conversation.messageCount > 1 && <span className="text-xs text-kumo-subtle">{conversation.messageCount}</span>}
												<span className="ml-auto shrink-0 text-xs text-kumo-subtle">{formatConversationDate(conversation.lastMessageAt)}</span>
											</div>
											<div className={`mt-1 truncate text-sm ${unread ? "font-semibold text-kumo-default" : "text-kumo-strong"}`}>{conversation.subject || "(no subject)"}</div>
											<p className="mt-1 line-clamp-1 text-xs text-kumo-subtle">{messageSnippet(conversation.snippet)}</p>
										</button>
										<button type="button" onClick={() => onToggleFollowUp(conversation)} aria-label={conversation.followUp ? "Remove star" : "Star conversation"} className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:text-kumo-default">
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

function EmptyView({ view, title, searching }: { view: InboxView; title?: string; searching?: boolean }) {
	return (
		<div className="grid h-full place-items-center px-8 text-center">
			<div>
				<h2 className="text-base font-semibold text-kumo-default">{searching ? "No matches" : "Nothing here"}</h2>
				<p className="mt-1 max-w-xs text-sm text-kumo-subtle">
					{searching
						? "Try fewer words or a search operator such as from: or subject:."
						: title
							? `No conversations in ${title.toLowerCase()}.`
							: view === "inbox"
								? "New messages will appear here."
								: `No items in ${viewTitles[view].toLowerCase()}.`}
				</p>
			</div>
		</div>
	);
}
