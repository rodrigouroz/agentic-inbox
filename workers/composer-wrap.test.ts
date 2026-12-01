import { describe, expect, it } from "vitest";
import { EDITOR_CONTENT_CLASS } from "../app/components/editorClasses";

describe("reply composer wrapping", () => {
	it("lets the editor shrink and wraps long tokens in links, code, and quotes", () => {
		const classes = EDITOR_CONTENT_CLASS.split(/\s+/);
		for (const required of ["min-w-0", "break-words", "[&_a]:wrap-anywhere", "[&_code]:wrap-anywhere", "[&_blockquote]:wrap-anywhere"]) {
			expect(classes).toContain(required);
		}
	});
});
