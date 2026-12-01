import { PaperclipIcon, XIcon } from "@phosphor-icons/react";
import {
	lazy,
	Suspense,
	type FormEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { escapeHtml, htmlToPlainText } from "~/lib/utils";
import type {
	InboxAddress,
	InboxConversationDetail,
	InboxCorrespondent,
	InboxDraft,
	SaveInboxDraftInput,
	SendInboxMessageInput,
} from "~/types";
import { RecipientField } from "./RecipientField";

const RichTextEditor = lazy(() => import("~/components/RichTextEditor"));
const MAX_MESSAGE_BYTES = 5 * 1024 * 1024;
const MESSAGE_OVERHEAD_BYTES = 64 * 1024;

export type ComposeMode = "new" | "reply" | "reply-all" | "forward" | "draft";

function encodedAttachmentSize(size: number): number {
	return Math.ceil(size / 3) * 4;
}

async function fileToBase64(file: File): Promise<string> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(binary);
}

function prefixedSubject(subject: string, prefix: "Re" | "Fwd") {
	return new RegExp(`^${prefix}:`, "i").test(subject) ? subject : `${prefix}: ${subject}`;
}

function signatureHtml(address?: InboxAddress) {
	const signature = address?.signature.trim();
	return signature
		? `<p><br></p><p>${escapeHtml(signature).replace(/\n/g, "<br>")}</p>`
		: "<p><br></p>";
}

function quotedMessage(conversation: InboxConversationDetail) {
	const message = conversation.messages.at(-1);
	if (!message) return "";
	const date = new Date(message.receivedAt ?? message.sentAt ?? conversation.lastMessageAt).toLocaleString();
	const body = escapeHtml(message.textBody || htmlToPlainText(message.htmlBody)).replace(/\n/g, "<br>");
	return `<blockquote><p>On ${escapeHtml(date)}, ${escapeHtml(message.from)} wrote:</p>${body}</blockquote>`;
}

function forwardBlock(conversation: InboxConversationDetail) {
	const message = conversation.messages.at(-1);
	if (!message) return "";
	const date = new Date(message.receivedAt ?? message.sentAt ?? conversation.lastMessageAt).toLocaleString();
	const body = escapeHtml(message.textBody || htmlToPlainText(message.htmlBody)).replace(/\n/g, "<br>");
	return `<blockquote><p><strong>Forwarded message</strong></p><p>From: ${escapeHtml(message.from)}<br>Date: ${escapeHtml(date)}<br>Subject: ${escapeHtml(message.subject)}</p>${body}</blockquote>`;
}

function replyRecipients(
	conversation: InboxConversationDetail | undefined,
	addresses: InboxAddress[],
	replyAll: boolean,
) {
	const message = [...(conversation?.messages ?? [])].reverse().find((item) => item.direction === "incoming");
	if (!message) return { to: [], cc: [] };
	const own = new Set(addresses.map((address) => address.email.toLowerCase()));
	const to = [message.from.toLowerCase()];
	const cc: string[] = [];
	if (replyAll) {
		for (const rawEmail of [...message.to, ...message.cc]) {
			const email = rawEmail.toLowerCase();
			if (!own.has(email) && !to.includes(email) && !cc.includes(email)) cc.push(email);
		}
	}
	return { to, cc };
}

function initialFields(
	mode: ComposeMode,
	addresses: InboxAddress[],
	conversation?: InboxConversationDetail,
	draft?: InboxDraft,
) {
	const primary = addresses.find((address) => address.primary && address.active)
		?? addresses.find((address) => address.active);
	if (draft) {
		return {
			from: draft.fromAddress,
			to: draft.to,
			cc: draft.cc,
			bcc: draft.bcc,
			subject: draft.subject,
			body: draft.htmlBody || `<p>${escapeHtml(draft.textBody).replace(/\n/g, "<br>")}</p>`,
		};
	}
	const recipients = replyRecipients(conversation, addresses, mode === "reply-all");
	if (mode === "reply" || mode === "reply-all") {
		return {
			from: primary?.email ?? "",
			...recipients,
			bcc: [],
			subject: prefixedSubject(conversation?.subject ?? "", "Re"),
			body: `${signatureHtml(primary)}${conversation ? quotedMessage(conversation) : ""}`,
		};
	}
	if (mode === "forward") {
		return {
			from: primary?.email ?? "",
			to: [],
			cc: [],
			bcc: [],
			subject: prefixedSubject(conversation?.subject ?? "", "Fwd"),
			body: `${signatureHtml(primary)}${conversation ? forwardBlock(conversation) : ""}`,
		};
	}
	return {
		from: primary?.email ?? "",
		to: [],
		cc: [],
		bcc: [],
		subject: "",
		body: signatureHtml(primary),
	};
}

export function ComposeMessage({
	mode,
	addresses,
	correspondents,
	conversation,
	draft,
	onClose,
	onSend,
	onSaveDraft,
	onDeleteDraft,
}: {
	mode: ComposeMode;
	addresses: InboxAddress[];
	correspondents: InboxCorrespondent[];
	conversation?: InboxConversationDetail;
	draft?: InboxDraft;
	onClose: () => void;
	onSend: (input: SendInboxMessageInput) => Promise<void>;
	onSaveDraft: (input: SaveInboxDraftInput) => Promise<InboxDraft>;
	onDeleteDraft: (id: string) => Promise<void>;
}) {
	const defaults = useMemo(
		() => initialFields(mode, addresses, conversation, draft),
		[mode, addresses, conversation, draft],
	);
	const [from, setFrom] = useState(defaults.from);
	const [to, setTo] = useState(defaults.to);
	const [cc, setCc] = useState(defaults.cc);
	const [bcc, setBcc] = useState(defaults.bcc);
	const [showCcBcc, setShowCcBcc] = useState(defaults.cc.length > 0 || defaults.bcc.length > 0);
	const [subject, setSubject] = useState(defaults.subject);
	const [body, setBody] = useState(defaults.body);
	const [files, setFiles] = useState<File[]>([]);
	const [isSending, setIsSending] = useState(false);
	const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
	const [error, setError] = useState<string | null>(null);
	const draftIdRef = useRef(draft?.id);
	const lastSavedRef = useRef(JSON.stringify(defaults));
	const savePromiseRef = useRef<Promise<string | undefined> | null>(null);

	const snapshot = JSON.stringify({ from, to, cc, bcc, subject, body });
	const plainBody = useMemo(() => htmlToPlainText(body), [body]);
	const hasDraftContent = to.length > 0 || cc.length > 0 || bcc.length > 0 || subject.trim() !== "" || plainBody.trim() !== "";

	const saveDraft = useCallback(async () => {
		if (savePromiseRef.current) return savePromiseRef.current;
		if (!from || !hasDraftContent || snapshot === lastSavedRef.current) return draftIdRef.current;
		const operation = (async () => {
			setSaveStatus("saving");
			try {
				const saved = await onSaveDraft({
					id: draftIdRef.current,
					...(mode !== "forward" && conversation ? { conversationId: conversation.id } : {}),
					fromAddress: from,
					to,
					cc,
					bcc,
					subject,
					textBody: plainBody,
					htmlBody: body,
				});
				draftIdRef.current = saved.id;
				lastSavedRef.current = snapshot;
				setSaveStatus("saved");
				return saved.id;
			} catch (saveError) {
				setSaveStatus("error");
				setError(saveError instanceof Error ? saveError.message : "Could not save draft.");
				return undefined;
			} finally {
				savePromiseRef.current = null;
			}
		})();
		savePromiseRef.current = operation;
		return operation;
	}, [bcc, body, cc, conversation, from, hasDraftContent, mode, onSaveDraft, plainBody, snapshot, subject, to]);

	useEffect(() => {
		if (isSending || !hasDraftContent || snapshot === lastSavedRef.current) return;
		const timer = window.setTimeout(() => void saveDraft(), 1_200);
		return () => window.clearTimeout(timer);
	}, [hasDraftContent, isSending, saveDraft, snapshot]);

	useEffect(() => {
		if (!from && defaults.from) setFrom(defaults.from);
	}, [defaults.from, from]);

	const close = async () => {
		if (hasDraftContent) {
			await saveDraft();
			if (snapshot !== lastSavedRef.current) await saveDraft();
		}
		else if (draftIdRef.current) await onDeleteDraft(draftIdRef.current);
		onClose();
	};

	const handleSubmit = async (event: FormEvent) => {
		event.preventDefault();
		setError(null);
		const textBody = plainBody;
		const estimatedSize = MESSAGE_OVERHEAD_BYTES
			+ new TextEncoder().encode(textBody + body).byteLength
			+ files.reduce((total, file) => total + encodedAttachmentSize(file.size), 0);
		if (estimatedSize > MAX_MESSAGE_BYTES) {
			setError("Message and attachments must stay under 5 MiB.");
			return;
		}
		if (to.length === 0 || !subject.trim() || !textBody.trim()) {
			setError("Add a recipient, subject and message before sending.");
			return;
		}
		setIsSending(true);
		try {
			const savedDraftId = await saveDraft();
			await onSend({
				...(mode !== "forward" && conversation ? { conversationId: conversation.id } : {}),
				from,
				to,
				cc,
				bcc,
				subject,
				textBody,
				htmlBody: body,
				attachments: await Promise.all(files.map(async (file) => ({
					filename: file.name,
					mimeType: file.type || "application/octet-stream",
					content: await fileToBase64(file),
				}))),
			});
			if (savedDraftId) await onDeleteDraft(savedDraftId);
			onClose();
		} catch (sendError) {
			setError(sendError instanceof Error ? sendError.message : "Could not send the message.");
		} finally {
			setIsSending(false);
		}
	};

	const title = mode === "reply-all" ? "Reply all" : mode === "forward" ? "Forward" : mode === "draft" ? "Edit draft" : mode === "reply" ? "Reply" : "New message";

	return (
		<div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 md:items-center md:p-6" role="presentation">
			<section className="flex max-h-[94svh] w-full max-w-3xl flex-col rounded-t-2xl bg-kumo-base shadow-2xl md:rounded-2xl" role="dialog" aria-modal="true" aria-labelledby="compose-title">
				<header className="flex min-h-14 items-center justify-between border-b border-kumo-line px-5">
					<div>
						<h2 id="compose-title" className="text-base font-semibold text-kumo-default">{title}</h2>
						<p aria-live="polite" className="text-xs text-kumo-subtle">
							{saveStatus === "saving" ? "Saving draft…" : saveStatus === "saved" ? "Draft saved" : saveStatus === "error" ? "Draft not saved" : "Autosave on"}
						</p>
					</div>
					<button type="button" onClick={() => void close()} aria-label="Close composer" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-kumo-subtle hover:bg-kumo-tint">
						<XIcon size={20} />
					</button>
				</header>
				<form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
					<div className="space-y-3 overflow-y-auto px-5 py-4">
						{addresses.filter((address) => address.active).length > 1 && (
							<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
								From
								<select value={from} onChange={(event) => setFrom(event.target.value)} className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default">
									{addresses.filter((address) => address.active).map((address) => <option key={address.email} value={address.email}>{address.displayName ? `${address.displayName} <${address.email}>` : address.email}</option>)}
								</select>
							</label>
						)}
						<RecipientField label="To" value={to} onChange={setTo} correspondents={correspondents} required autoFocus />
						{showCcBcc ? (
							<>
								<RecipientField label="Cc" value={cc} onChange={setCc} correspondents={correspondents} />
								<RecipientField label="Bcc" value={bcc} onChange={setBcc} correspondents={correspondents} />
							</>
						) : (
							<button type="button" onClick={() => setShowCcBcc(true)} className="text-left text-xs font-medium text-kumo-brand">Add Cc or Bcc</button>
						)}
						<label className="grid gap-1 text-xs font-medium text-kumo-subtle">
							Subject
							<input type="text" value={subject} onChange={(event) => setSubject(event.target.value)} required className="min-h-11 rounded-lg border border-kumo-line bg-kumo-base px-3 text-sm text-kumo-default" />
						</label>
						<div className="grid grid-cols-1 gap-1 text-xs font-medium text-kumo-subtle">
							<span>Message</span>
							<div className="min-h-56 min-w-0">
								<Suspense fallback={<div className="min-h-56 animate-pulse rounded-lg bg-kumo-fill" />}>
									<RichTextEditor value={body} onChange={setBody} />
								</Suspense>
							</div>
						</div>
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
						<button type="submit" disabled={isSending || to.length === 0 || !subject.trim() || !plainBody.trim()} className="min-h-11 rounded-lg bg-kumo-brand px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
							{isSending ? "Sending…" : "Send"}
						</button>
					</footer>
				</form>
			</section>
		</div>
	);
}
