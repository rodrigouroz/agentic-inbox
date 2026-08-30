import { describe, expect, it } from "vitest";
import { buildIncomingNotification } from "./push";

describe("incoming email push payload", () => {
	it("shows sender and subject and opens the stored conversation", () => {
		expect(buildIncomingNotification({
			conversationId: "conversation-1",
			messageId: "message-1",
			from: "sender@example.com",
			subject: "Quarterly update",
		})).toEqual({
			title: "sender@example.com",
			body: "Quarterly update",
			icon: "/icons/icon-192.png",
			badge: "/icons/badge-96.png",
			data: {
				url: "/inbox/inbox?conversation=conversation-1&message=message-1",
			},
		});
	});

	it("normalizes untrusted headers and falls back when the subject is empty", () => {
		expect(buildIncomingNotification({
			conversationId: "conversation/2",
			messageId: "message/2",
			from: " Sender\r\n Name ",
			subject: "\u202e",
		})).toMatchObject({
			title: "Sender Name",
			body: "(No subject)",
			data: {
				url: "/inbox/inbox?conversation=conversation%2F2&message=message%2F2",
			},
		});
	});
});
