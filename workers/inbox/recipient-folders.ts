export const RECIPIENT_FOLDERS = {
	JOBS: { id: "jobs", name: "Jobs" },
	OTHER: { id: "other", name: "Other" },
} as const;

const INBOX_RECIPIENTS = new Set([
	"hello@rodrigouroz.com",
	"hola@rodrigouroz.com",
]);

const JOBS_RECIPIENT = "jobs@rodrigouroz.com";

export type RecipientFolderName =
	| (typeof RECIPIENT_FOLDERS)[keyof typeof RECIPIENT_FOLDERS]["name"]
	| null;

/**
 * Pick one deterministic folder for a Conversation that has one or more
 * receiving Addresses. Inbox aliases win over Jobs, and Jobs wins over Other,
 * so repeated deliveries for multiple aliases cannot change the result based
 * on arrival order.
 */
export function recipientFolderName(
	recipients: readonly string[],
): RecipientFolderName {
	const normalized = new Set(
		recipients.map((recipient) => recipient.trim().toLowerCase()),
	);
	if ([...INBOX_RECIPIENTS].some((recipient) => normalized.has(recipient))) {
		return null;
	}
	if (normalized.has(JOBS_RECIPIENT)) return RECIPIENT_FOLDERS.JOBS.name;
	return RECIPIENT_FOLDERS.OTHER.name;
}
