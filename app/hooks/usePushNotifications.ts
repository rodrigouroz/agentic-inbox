import { useCallback, useEffect, useState } from "react";
import api from "~/services/api";

export type PushNotificationStatus =
	| "loading"
	| "unsupported"
	| "disabled"
	| "enabling"
	| "enabled"
	| "disabling"
	| "denied"
	| "error";

interface SerializedPushSubscription {
	endpoint: string;
	expirationTime: number | null;
	keys: { p256dh: string; auth: string };
}

function supportsPushNotifications(): boolean {
	return (
		typeof window !== "undefined" &&
		"serviceWorker" in navigator &&
		"PushManager" in window &&
		"Notification" in window
	);
}

function serializeSubscription(
	subscription: PushSubscription,
): SerializedPushSubscription {
	const serialized = subscription.toJSON();
	const p256dh = serialized.keys?.p256dh;
	const auth = serialized.keys?.auth;
	if (!p256dh || !auth) {
		throw new Error("The browser returned an incomplete push subscription.");
	}
	return {
		endpoint: subscription.endpoint,
		expirationTime: subscription.expirationTime,
		keys: { p256dh, auth },
	};
}

function base64UrlToArrayBuffer(value: string): ArrayBuffer {
	const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
	const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let index = 0; index < binary.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}
	return bytes.buffer;
}

export function usePushNotifications() {
	const [status, setStatus] = useState<PushNotificationStatus>("loading");
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		if (!supportsPushNotifications()) {
			setStatus("unsupported");
			return () => {
				active = false;
			};
		}

		void navigator.serviceWorker
			.getRegistration("/")
			.then(async (registration) => {
				void registration?.update().catch(() => undefined);
				const subscription = await registration?.pushManager.getSubscription();
				if (!active) return;
				if (subscription) {
					await api.subscribeToPush(serializeSubscription(subscription));
					if (active) setStatus("enabled");
					return;
				}
				setStatus(Notification.permission === "denied" ? "denied" : "disabled");
			})
			.catch((error: unknown) => {
				if (!active) return;
				setErrorMessage(error instanceof Error ? error.message : "Push setup failed.");
				setStatus("error");
			});

		return () => {
			active = false;
		};
	}, []);

	const enable = useCallback(async () => {
		if (!supportsPushNotifications()) {
			setStatus("unsupported");
			return;
		}
		setStatus("enabling");
		setErrorMessage(null);
		let createdSubscription: PushSubscription | null = null;
		try {
			const permission =
				Notification.permission === "granted"
					? "granted"
					: await Notification.requestPermission();
			if (permission !== "granted") {
				setStatus(permission === "denied" ? "denied" : "disabled");
				return;
			}

			const { configured, publicKey } = await api.getPushConfig();
			if (!configured || !publicKey) {
				throw new Error("Push notifications are not configured on the server yet.");
			}
			const registration = await navigator.serviceWorker.register("/sw.js", {
				scope: "/",
				updateViaCache: "none",
			});
			let subscription = await registration.pushManager.getSubscription();
			if (!subscription) {
				subscription = await registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: base64UrlToArrayBuffer(publicKey),
				});
				createdSubscription = subscription;
			}
			await api.subscribeToPush(serializeSubscription(subscription));
			setStatus("enabled");
		} catch (error) {
			if (createdSubscription) {
				await createdSubscription.unsubscribe().catch(() => false);
			}
			setErrorMessage(error instanceof Error ? error.message : "Push setup failed.");
			setStatus("error");
		}
	}, []);

	const disable = useCallback(async () => {
		if (!supportsPushNotifications()) return;
		setStatus("disabling");
		setErrorMessage(null);
		try {
			const registration = await navigator.serviceWorker.getRegistration("/");
			const subscription = await registration?.pushManager.getSubscription();
			if (subscription) {
				await api.unsubscribeFromPush(subscription.endpoint);
				await subscription.unsubscribe();
			}
			setStatus("disabled");
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : "Could not disable push.");
			setStatus("error");
		}
	}, []);

	return { status, errorMessage, enable, disable };
}
