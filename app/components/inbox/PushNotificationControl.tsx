import { BellIcon } from "@phosphor-icons/react";
import { usePushNotifications } from "~/hooks/usePushNotifications";

export function PushNotificationControl() {
	const { status, errorMessage, enable, disable } = usePushNotifications();
	const enabled = status === "enabled";
	const busy = status === "loading" || status === "enabling" || status === "disabling";
	const unavailable = status === "unsupported" || status === "denied";
	const label = enabled
		? "Notifications on"
		: status === "denied"
			? "Notifications blocked"
			: status === "unsupported"
				? "Notifications unavailable"
				: busy
					? "Checking notifications…"
					: "Enable notifications";
	const detail = errorMessage ?? (
		enabled
			? "Enabled on this device."
			: status === "denied"
				? "Allow notifications in your device settings."
				: status === "unsupported"
					? "Install the PWA on iPhone, or use a browser with Web Push."
					: "Get an alert when a new email arrives."
	);

	return (
		<div className="mt-auto border-t border-kumo-line px-1 pt-3">
			<button
				type="button"
				onClick={() => (enabled ? void disable() : void enable())}
				disabled={busy || unavailable}
				aria-pressed={enabled}
				className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-kumo-strong transition-colors hover:bg-kumo-tint disabled:cursor-not-allowed disabled:opacity-60"
			>
				<BellIcon size={19} weight={enabled ? "fill" : "regular"} />
				<span className="flex-1">{label}</span>
				{enabled && <span className="text-xs font-medium text-kumo-brand">On</span>}
			</button>
			<p aria-live="polite" className="px-3 pb-1 text-xs leading-5 text-kumo-subtle">
				{detail}
			</p>
		</div>
	);
}
