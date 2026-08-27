import { getSnippetText } from "~/lib/utils";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
	month: "short",
	day: "numeric",
});
const timeFormatter = new Intl.DateTimeFormat(undefined, {
	hour: "numeric",
	minute: "2-digit",
});
const detailFormatter = new Intl.DateTimeFormat(undefined, {
	dateStyle: "medium",
	timeStyle: "short",
});

export function formatConversationDate(value: string): string {
	const date = new Date(value);
	const today = new Date();
	return date.toDateString() === today.toDateString()
		? timeFormatter.format(date)
		: dateFormatter.format(date);
}

export function formatMessageDate(value: string | null): string {
	return value ? detailFormatter.format(new Date(value)) : "";
}

export function displayAddress(value: string): string {
	return value.split("@")[0] || value;
}

export function messageSnippet(value: string): string {
	return getSnippetText(value, 120);
}
