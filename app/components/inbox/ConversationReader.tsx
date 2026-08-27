import {
	ArchiveBoxIcon,
	ArrowLeftIcon,
	ArrowUUpLeftIcon,
	TrayIcon,
	StarIcon,
	TrashIcon,
	WarningCircleIcon,
} from "@phosphor-icons/react";
import EmailIframe from "~/components/EmailIframe";
import api from "~/services/api";
import type { ConversationState, InboxConversationDetail, InboxMessage } from "~/types";
import { displayAddress, formatMessageDate } from "./format";

function MessageBody({ message }: { message: InboxMessage }) {
	return message.htmlBody ? (
		<EmailIframe body={message.htmlBody} autoSize />
	) : (
		<div className="whitespace-pre-wrap break-words text-[15px] leading-7 text-kumo-default">
			{message.textBody}
		</div>
	);
}

function ReaderAction({
	label,
	icon,
	onClick,
}: {
	label: string;
	icon: React.ReactNode;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={label}
			className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-kumo-strong hover:bg-kumo-tint hover:text-kumo-default"
		>
			{icon}
			<span className="hidden xl:inline">{label}</span>
		</button>
	);
}

export function ConversationReader({
	conversation,
	isLoading,
	onBack,
	onReply,
	onToggleFollowUp,
	onStateChange,
}: {
	conversation?: InboxConversationDetail;
	isLoading: boolean;
	onBack: () => void;
	onReply: () => void;
	onToggleFollowUp: () => void;
	onStateChange: (state: ConversationState) => void;
}) {
	if (isLoading) {
		return <div className="h-full animate-pulse bg-kumo-base p-6"><div className="h-8 w-1/2 rounded bg-kumo-fill" /></div>;
	}
	if (!conversation) {
		return (
			<div className="grid h-full place-items-center bg-kumo-base p-8 text-center">
				<div>
					<h2 className="text-base font-semibold text-kumo-default">Select a conversation</h2>
					<p className="mt-1 text-sm text-kumo-subtle">Its messages will appear here.</p>
				</div>
			</div>
		);
	}

	return (
		<article className="flex h-full min-w-0 flex-col bg-kumo-base">
			<header className="border-b border-kumo-line px-4 py-3 md:px-6">
				<div className="flex items-start gap-3">
					<button
						type="button"
						onClick={onBack}
						aria-label="Back to conversations"
						className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-tint md:hidden"
					>
						<ArrowLeftIcon size={20} />
					</button>
					<div className="min-w-0 flex-1 pt-1">
						<h1 className="truncate text-xl font-semibold text-kumo-default">
							{conversation.subject || "(no subject)"}
						</h1>
						<p className="mt-1 text-xs text-kumo-subtle">
							{conversation.messageCount} message{conversation.messageCount === 1 ? "" : "s"}
						</p>
					</div>
				</div>
				<div className="mt-3 flex items-center gap-1 overflow-x-auto">
					<ReaderAction label="Reply" icon={<ArrowUUpLeftIcon size={18} />} onClick={onReply} />
					{conversation.state === "archive" ? (
						<ReaderAction label="Move to inbox" icon={<TrayIcon size={18} />} onClick={() => onStateChange("inbox")} />
					) : (
						<ReaderAction label="Archive" icon={<ArchiveBoxIcon size={18} />} onClick={() => onStateChange("archive")} />
					)}
					<ReaderAction
						label={conversation.followUp ? "Unstar" : "Star"}
						icon={<StarIcon size={18} weight={conversation.followUp ? "fill" : "regular"} />}
						onClick={onToggleFollowUp}
					/>
					<ReaderAction label="Spam" icon={<WarningCircleIcon size={18} />} onClick={() => onStateChange("spam")} />
					<ReaderAction label="Trash" icon={<TrashIcon size={18} />} onClick={() => onStateChange("trash")} />
				</div>
			</header>

			<div className="flex-1 overflow-y-auto">
				{conversation.messages.map((message) => (
					<section key={message.id} className="border-b border-kumo-line px-5 py-6 md:px-8">
						<div className="mb-5 flex items-start gap-3">
							<div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-kumo-fill text-sm font-semibold text-kumo-default">
								{displayAddress(message.from).charAt(0).toUpperCase()}
							</div>
							<div className="min-w-0 flex-1">
								<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
									<div className="truncate text-sm font-semibold text-kumo-default">{message.from}</div>
									<time className="shrink-0 text-xs text-kumo-subtle">
										{formatMessageDate(message.receivedAt ?? message.sentAt)}
									</time>
								</div>
								<div className="mt-0.5 truncate text-xs text-kumo-subtle">to {message.to.join(", ")}</div>
							</div>
						</div>
						<MessageBody message={message} />
						{message.attachments.length > 0 && (
							<div className="mt-6 space-y-2 border-t border-kumo-line pt-4">
								{message.attachments.map((attachment, index) => (
									<a
										key={attachment.id ?? `${attachment.filename}-${index}`}
										href={attachment.id ? api.inboxAttachmentUrl(attachment.id) : undefined}
										className="flex min-h-11 items-center justify-between rounded-lg border border-kumo-line px-3 text-sm text-kumo-strong no-underline hover:bg-kumo-tint"
										download={attachment.filename}
									>
										<span className="truncate">{attachment.filename}</span>
										<span className="ml-3 shrink-0 text-xs text-kumo-subtle">{Math.ceil(attachment.size / 1024)} KB</span>
									</a>
								))}
							</div>
						)}
					</section>
				))}
			</div>
		</article>
	);
}
