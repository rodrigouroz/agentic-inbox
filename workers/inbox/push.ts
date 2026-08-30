import webpush, { type PushSubscription } from "web-push";
import type { IncomingPushNotification, PushDeliveryResult } from "./types";

export interface VapidConfig {
	publicKey: string;
	privateKey: string;
	subject: string;
}

export interface PushNotificationPayload {
	title: string;
	body: string;
	icon: string;
	badge: string;
	data: { url: string };
}

export interface PushDelivery {
	result: PushDeliveryResult;
	deadEndpoints: string[];
}

function notificationText(
	value: string | undefined,
	fallback: string,
	maxLength: number,
): string {
	const normalized = (value ?? "")
		.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/gi, " ")
		.replace(/\s+/g, " ")
		.trim() || fallback;
	const characters = Array.from(normalized);
	return characters.length <= maxLength
		? normalized
		: `${characters.slice(0, maxLength - 1).join("")}…`;
}

export function buildIncomingNotification(
	input: IncomingPushNotification,
): PushNotificationPayload {
	return {
		title: notificationText(input.from, "Unknown sender", 96),
		body: notificationText(input.subject, "(No subject)", 180),
		icon: "/icons/icon-192.png",
		badge: "/icons/badge-96.png",
		data: {
			url: `/inbox/inbox?conversation=${encodeURIComponent(input.conversationId)}&message=${encodeURIComponent(input.messageId)}`,
		},
	};
}

export async function deliverPushNotifications(
	subscriptions: PushSubscription[],
	payload: PushNotificationPayload,
	vapid: VapidConfig,
): Promise<PushDelivery> {
	const deadEndpoints: string[] = [];
	let sent = 0;
	let failed = 0;

	await Promise.all(
		subscriptions.map(async (subscription) => {
			try {
				await webpush.sendNotification(subscription, JSON.stringify(payload), {
					TTL: 24 * 60 * 60,
					urgency: "high",
					vapidDetails: vapid,
				});
				sent += 1;
			} catch (error) {
				failed += 1;
				if (
					error instanceof webpush.WebPushError &&
					(error.statusCode === 404 || error.statusCode === 410)
				) {
					deadEndpoints.push(subscription.endpoint);
				}
			}
		}),
	);

	return {
		result: {
			sent,
			failed,
			removed: deadEndpoints.length,
			skipped: null,
		},
		deadEndpoints,
	};
}
