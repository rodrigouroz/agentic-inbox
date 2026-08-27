import { PaperclipIcon, XIcon } from "@phosphor-icons/react";
import { type FormEvent, useMemo, useState } from "react";
import type { InboxAddress, InboxConversationDetail, SendInboxMessageInput } from "~/types";

const MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const MESSAGE_OVERHEAD_BYTES = 64 * 1024;

function encodedAttachmentSize(size: number): number {
	return Math.ceil(size / 3) * 4;
}

function splitAddresses(value: string): string[] {
	return value.split(",").map((address) => address.trim()).filter(Boolean);
}

async function fileToBase64(file: File): Promise<string> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(binary);
}

function replyDefaults(conversation?: InboxConversationDetail) {
	const lastIncoming = [...(conversation?.messages ?? [])]
		.reverse()
		.find((message) => message.direction === "incoming");
	return {
		to: lastIncoming?.from ?? "",
		subject: conversation
			? /^re:/i.test(conversation.subject)
				? conversation.subject
				: `Re: ${conversation.subject}`
			: "",
	};
}

export function ComposeMessage({
	addresses,
	conversation,
	onClose,
	onSend,
}: {
	addresses: InboxAddress[];
	conversation?: InboxConversationDetail;
	onClose: () => void;
	onSend: (input: SendInboxMessageInput) => Promise<void>;
}) {
	const defaults = useMemo(() => replyDefaults(conversation), [conversation]);
	const primary = addresses.find((address) => address.primary) ?? addresses[0];
	const [from, setFrom] = useState(primary?.email ?? "hello@rodrigouroz.com");
	const [to, setTo] = useState(defaults.to);
	const [cc, setCc] = useState("");
	const [subject, setSubject] = useState(defaults.subject);
	const [body, setBody] = useState("");
	const [files, setFiles] = useState<File[]>([]);
	const [isSending, setIsSending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setError(null);
		const estimatedSize = MESSAGE_OVERHEAD_BYTES
			+ new TextEncoder().encode(body).byteLength
			+ files.reduce((total, file) => total + encodedAttachmentSize(file.size), 0);
		if (estimatedSize > MAX_MESSAGE_BYTES) {
			setError("Message and attachments must stay under 5 MiB.");
			return;
		}
		setIsSending(true);
		try {
			const signature = addresses.find((address) => address.email === from)?.signature.trim();
			const textBody = signature ? `${body.trimEnd()}\n\n${signature}` : body;
			await onSend({
				conversationId: conversation?.id,
				from,
				to: splitAddresses(to),
				cc: splitAddresses(cc),
				subject,
				textBody,
				attachments: await Promise.all(files.map(async (file) => ({
					filename: file.name,
					mimeType: file.type || "application/octet-stream",
					content: await fileToBase64(file),
				}))),
			});
			onClose();
		} catch (sendError) {
			setError(sendError instanceof Error ? sendError.message : "Could not send the message.");
		} finally {
			setIsSending(false);
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 md:items-center md:p-6" role="presentation">
			<section className="flex max-h-[92svh] w-full max-w-2xl flex-col rounded-t-2xl bg-kumo-base shadow-2xl md:rounded-2xl" role="dialog" aria-modal="true" aria-labelledby="compose-title">
				<header className="flex min-h-14 items-center justify-between border-b border-kumo-line px-5">
					<h2 id="compose-title" className="text-base font-semibold text-kumo-default">
						{conversation ? "Reply" : "New message"}
					</h2>
					<button type="button" onClick={onClose} aria-label="Close composer" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-tint">
						<XIcon size={20} />
					</button>
				</header>
				<form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
					<div className="space-y-3 overflow-y-auto px-5 py-4">
						{addresses.length > 1 && (
							<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
								From
								<select value={from} onChange={(event) => setFrom(event.target.value)} className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default">
									{addresses.filter((address) => address.active).map((address) => <option key={address.email} value={address.email}>{address.email}</option>)}
								</select>
							</label>
						)}
						<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
							To
							<input type="text" inputMode="email" value={to} onChange={(event) => setTo(event.target.value)} required className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default" placeholder="person@example.com" />
						</label>
						<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
							Cc <span className="font-normal">(optional)</span>
							<input type="text" inputMode="email" value={cc} onChange={(event) => setCc(event.target.value)} className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default" />
						</label>
						<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
							Subject
							<input type="text" value={subject} onChange={(event) => setSubject(event.target.value)} required className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default" />
						</label>
						<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
							Message
							<textarea value={body} onChange={(event) => setBody(event.target.value)} required rows={10} autoFocus className="min-h-48 resize-y rounded-lg border border-kumo-line bg-kumo-base p-3 text-[15px] leading-6 text-kumo-default" />
						</label>
						{files.length > 0 && (
							<ul className="space-y-1 text-sm text-kumo-strong">
								{files.map((file) => <li key={`${file.name}-${file.lastModified}`}>{file.name} · {Math.ceil(file.size / 1024)} KB</li>)}
							</ul>
						)}
						{error && <p role="alert" className="text-sm text-red-600">{error}</p>}
					</div>
					<footer className="flex items-center justify-between border-t border-kumo-line px-5 py-3">
						<label className="grid min-h-11 cursor-pointer place-items-center rounded-lg px-3 text-kumo-subtle hover:bg-kumo-tint" aria-label="Attach files">
							<PaperclipIcon size={20} />
							<input type="file" multiple className="sr-only" onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
						</label>
						<button type="submit" disabled={isSending || !to.trim() || !subject.trim() || !body.trim()} className="min-h-11 rounded-lg bg-kumo-brand px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
							{isSending ? "Sending…" : "Send"}
						</button>
					</footer>
				</form>
			</section>
		</div>
	);
}
