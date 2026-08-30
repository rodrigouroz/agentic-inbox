// @ts-nocheck -- this classic service worker runs with ServiceWorkerGlobalScope, not Window.
self.addEventListener("install", (event) => {
	event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
	event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
	if (!event.data) return;

	let payload;
	try {
		payload = event.data.json();
	} catch {
		payload = {};
	}

	const requestedUrl = new URL(payload?.data?.url || "/inbox/inbox", self.location.origin);
	const url = requestedUrl.origin === self.location.origin
		? requestedUrl.href
		: new URL("/inbox/inbox", self.location.origin).href;

	event.waitUntil(
		self.registration.showNotification(payload?.title || "New email", {
			body: payload?.body || "Tap to open your inbox.",
			icon: payload?.icon || "/icons/icon-192.png",
			badge: payload?.badge || "/icons/badge-96.png",
			tag: payload?.tag,
			data: { url },
		}),
	);
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const requestedUrl = new URL(
		event.notification.data?.url || "/inbox/inbox",
		self.location.origin,
	);
	const url = requestedUrl.origin === self.location.origin
		? requestedUrl.href
		: new URL("/inbox/inbox", self.location.origin).href;

	event.waitUntil((async () => {
		const windowClients = await self.clients.matchAll({
			type: "window",
			includeUncontrolled: true,
		});
		for (const client of windowClients) {
			if (new URL(client.url).origin !== self.location.origin) continue;
			if ("navigate" in client) {
				try {
					const navigatedClient = await client.navigate(url);
					if (navigatedClient) return navigatedClient.focus();
				} catch {
					// Fall through to openWindow when the PWA client rejects navigation.
				}
			}
			break;
		}
		return self.clients.openWindow(url);
	})());
});
