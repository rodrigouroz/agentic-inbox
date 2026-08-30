import { Autocomplete } from "@base-ui/react/autocomplete";
import { XIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import type { InboxCorrespondent } from "~/types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function splitInput(value: string): string[] {
	return value
		.split(/[,;\s]+/)
		.map((part) => part.trim().toLowerCase())
		.filter((part) => EMAIL_PATTERN.test(part));
}

export function RecipientField({
	label,
	value,
	onChange,
	correspondents,
	required,
	autoFocus,
}: {
	label: string;
	value: string[];
	onChange: (value: string[]) => void;
	correspondents: InboxCorrespondent[];
	required?: boolean;
	autoFocus?: boolean;
}) {
	const [query, setQuery] = useState("");
	const [highlighted, setHighlighted] = useState<InboxCorrespondent>();
	const selected = useMemo(() => new Set(value.map((email) => email.toLowerCase())), [value]);
	const items = useMemo(
		() => correspondents.filter((item) => !selected.has(item.email.toLowerCase())),
		[correspondents, selected],
	);

	const add = (emails: string[]) => {
		if (emails.length === 0) return;
		const next = [...value];
		const seen = new Set(value.map((email) => email.toLowerCase()));
		for (const email of emails) {
			if (!seen.has(email)) {
				seen.add(email);
				next.push(email);
			}
		}
		onChange(next);
		setQuery("");
	};

	return (
		<div className="grid gap-1 text-xs font-medium text-kumo-subtle">
			<span>{label}{required ? "" : " (optional)"}</span>
			<div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border border-kumo-line bg-kumo-base px-2 py-1.5 focus-within:ring-1 focus-within:ring-kumo-ring">
				{value.map((email) => (
					<span key={email} className="flex min-h-8 items-center gap-1 rounded-md bg-kumo-fill px-2 text-sm font-normal text-kumo-default">
						<span className="max-w-56 truncate">{email}</span>
						<button
							type="button"
							onClick={() => onChange(value.filter((item) => item !== email))}
							aria-label={`Remove ${email}`}
							className="grid min-h-7 min-w-7 place-items-center rounded text-kumo-subtle hover:text-kumo-default"
						>
							<XIcon size={14} />
						</button>
					</span>
				))}
				<Autocomplete.Root
					items={items}
					value={query}
					onValueChange={(nextValue) => {
						setQuery(nextValue);
						if (/[,;]\s*$/.test(nextValue)) add(splitInput(nextValue));
					}}
					onItemHighlighted={setHighlighted}
					itemToStringValue={(item) => item.email}
					openOnInputClick
					autoHighlight
				>
					<Autocomplete.Input
						type="email"
						inputMode="email"
						autoFocus={autoFocus}
						required={required && value.length === 0}
						placeholder={value.length === 0 ? "person@example.com" : "Add another"}
						className="min-h-8 min-w-44 flex-1 bg-transparent px-1 text-sm font-normal text-kumo-default outline-none placeholder:text-kumo-subtle"
						onKeyDown={(event) => {
							if (event.key === "Backspace" && !query && value.length > 0) {
								onChange(value.slice(0, -1));
							}
							if (event.key === "Enter" || event.key === "Tab") {
								const candidates = highlighted ? [highlighted.email] : splitInput(query);
								if (candidates.length > 0) {
									event.preventDefault();
									add(candidates);
								}
							}
						}}
						onBlur={() => add(splitInput(query))}
					/>
					<Autocomplete.Portal>
						<Autocomplete.Positioner sideOffset={4} className="z-[70] outline-none">
							<Autocomplete.Popup className="w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-hidden rounded-lg border border-kumo-line bg-kumo-base shadow-xl">
								<Autocomplete.Empty className="px-3 py-2 text-sm text-kumo-subtle">
									Type a complete email address.
								</Autocomplete.Empty>
								<Autocomplete.List className="max-h-56 overflow-y-auto p-1 outline-none">
									{(item: InboxCorrespondent) => (
										<Autocomplete.Item
											key={item.email}
											value={item}
											onClick={() => add([item.email])}
											className="cursor-default rounded-md px-3 py-2 text-sm text-kumo-default outline-none data-highlighted:bg-kumo-tint"
										>
											<div className="truncate">{item.displayName || item.email}</div>
											{item.displayName && <div className="truncate text-xs text-kumo-subtle">{item.email}</div>}
										</Autocomplete.Item>
									)}
								</Autocomplete.List>
							</Autocomplete.Popup>
						</Autocomplete.Positioner>
					</Autocomplete.Portal>
				</Autocomplete.Root>
			</div>
		</div>
	);
}
