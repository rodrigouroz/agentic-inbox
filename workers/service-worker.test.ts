// @ts-nocheck -- imports the classic public service worker into a controlled test scope.
import { beforeAll, describe, expect, it, vi } from "vitest";

type ServiceWorkerHandler = (event: {
	notification: { close(): void; data?: { url?: string } };
	waitUntil(promise: Promise<unknown>): void;
}) => void;

const handlers = new Map<string, ServiceWorkerHandler>();
const focus = vi.fn(async () => undefined);
const openWindow = vi.fn(async () => undefined);

beforeAll(async () => {
	vi.stubGlobal("self", {
		location: { origin: "https://inbox.example.com" },
		addEventListener: (type: string, handler: ServiceWorkerHandler) => {
			handlers.set(type, handler);
		},
		clients: {
			matchAll: vi.fn(async () => [{
				url: "https://inbox.example.com/inbox/inbox",
				focus,
			}]),
			openWindow,
		},
		registration: { showNotification: vi.fn() },
	});
	await import("../public/sw.js");
});

describe("push notification navigation", () => {
	it("opens the deep link when an existing PWA client cannot navigate", async () => {
		let completion: Promise<unknown> | undefined;
		handlers.get("notificationclick")?.({
			notification: {
				close: vi.fn(),
				data: {
					url: "https://inbox.example.com/inbox/inbox?conversation=conversation-1",
				},
			},
			waitUntil: (promise) => {
				completion = promise;
			},
		});

		await completion;

		expect(openWindow).toHaveBeenCalledWith(
			"https://inbox.example.com/inbox/inbox?conversation=conversation-1",
		);
		expect(focus).not.toHaveBeenCalled();
	});
});
