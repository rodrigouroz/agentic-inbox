import { afterEach, describe, expect, it, vi } from "vitest";
import api, { ApiError } from "../app/services/api";

describe("API client Cloudflare Access handling", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("marks API calls as AJAX requests and includes same-origin credentials", async () => {
		let requestInit: RequestInit | undefined;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url: string, init?: RequestInit) => {
				requestInit = init;
				return Response.json({ configuredAddresses: [] });
			}),
		);

		await api.getInboxConfig();

		expect(requestInit?.credentials).toBe("same-origin");
		expect(new Headers(requestInit?.headers).get("X-Requested-With")).toBe(
			"XMLHttpRequest",
		);
	});

	it("reloads the current page when Access reports an expired session", async () => {
		const reload = vi.fn();
		vi.stubGlobal("window", { location: { reload } });
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				new Response("Access session expired", { status: 401 }),
			),
		);

		await expect(api.getInboxConfig()).rejects.toEqual(
			expect.objectContaining<Partial<ApiError>>({ status: 401 }),
		);
		expect(reload).toHaveBeenCalledOnce();
	});
});
