# Use native SQLite behind the inbox module

V2 will not carry the current mixture of Drizzle and hand-written SQL. `InboxDO` will be a deep module whose small domain-level interface is shared by production callers and tests, while schema, explicit migrations, SQL queries, and persistence invariants remain private to its implementation; no repository interfaces or ORM adapters will be introduced without a second real implementation that justifies a seam.
