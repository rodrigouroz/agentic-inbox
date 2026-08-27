// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
	index("routes/inbox-index.tsx"),
	route("inbox/:view?", "routes/inbox.tsx"),
	route("mailbox/*", "routes/legacy-inbox-redirect.tsx"),
	route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
