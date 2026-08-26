export { InboxDO } from "./index";

export default {
	fetch(): Response {
		return new Response("InboxDO test worker");
	},
} satisfies ExportedHandler<Cloudflare.Env>;
