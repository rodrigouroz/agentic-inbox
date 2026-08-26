# Remove MCP from V2

The current product goal is a private web Inbox with contextual assistance, and no active use case requires external agents to operate mail. V2 will remove the MCP Durable Object, routes, tools, UI, and authentication surface; a future MCP integration may be added as an independent adapter over the `InboxDO` interface if a real use case justifies it.
