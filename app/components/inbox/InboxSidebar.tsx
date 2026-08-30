import {
	ArchiveBoxIcon,
	PaperPlaneTiltIcon,
	StarIcon,
	TrashIcon,
	TrayIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import { NavLink } from "react-router";
import { PushNotificationControl } from "./PushNotificationControl";
import type { InboxNavigationCounts } from "~/types";
import type { InboxView } from "~/queries/inbox";

const links: Array<{
	view: InboxView;
	label: string;
	icon: React.ReactNode;
	count?: keyof InboxNavigationCounts;
}> = [
	{ view: "inbox", label: "Inbox", icon: <TrayIcon size={19} />, count: "unread" },
	{ view: "starred", label: "Starred", icon: <StarIcon size={19} />, count: "starred" },
	{ view: "sent", label: "Sent", icon: <PaperPlaneTiltIcon size={19} /> },
	{ view: "archive", label: "Archive", icon: <ArchiveBoxIcon size={19} />, count: "archive" },
	{ view: "spam", label: "Spam", icon: <WarningCircleIcon size={19} />, count: "spam" },
	{ view: "trash", label: "Trash", icon: <TrashIcon size={19} />, count: "trash" },
];

export function InboxSidebar({
	counts,
	onCompose,
	onNavigate,
}: {
	counts?: InboxNavigationCounts;
	onCompose: () => void;
	onNavigate?: () => void;
}) {
	return (
		<aside className="flex h-full w-64 shrink-0 flex-col border-r border-kumo-line bg-kumo-recessed p-3">
			<div className="px-3 pb-5 pt-2">
				<div className="text-base font-semibold text-kumo-default">Rodrigo Uroz</div>
				<div className="mt-0.5 text-sm text-kumo-subtle">hello@rodrigouroz.com</div>
			</div>
			<button
				type="button"
				onClick={onCompose}
				className="mb-4 min-h-11 rounded-lg bg-kumo-brand px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90"
			>
				Compose
			</button>
			<nav aria-label="Inbox views" className="space-y-1">
				{links.map((link) => {
					const count = link.count && counts ? counts[link.count] : 0;
					return (
						<NavLink
							key={link.view}
							to={`/inbox/${link.view}`}
							onClick={onNavigate}
							className={({ isActive }) =>
								`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm no-underline transition-colors ${
									isActive
										? "bg-kumo-fill font-semibold text-kumo-default"
										: "text-kumo-strong hover:bg-kumo-tint"
								}`
							}
						>
							{link.icon}
							<span className="flex-1">{link.label}</span>
							{Boolean(count) && <span className="text-xs tabular-nums">{count}</span>}
						</NavLink>
					);
				})}
			</nav>
			<PushNotificationControl />
		</aside>
	);
}
