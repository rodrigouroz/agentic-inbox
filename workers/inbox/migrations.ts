interface InboxMigration {
	version: number;
	sql: string;
}

const inboxMigrations: InboxMigration[] = [
	{
		version: 1,
		sql: `
			CREATE TABLE addresses (
				email TEXT PRIMARY KEY COLLATE NOCASE,
				display_name TEXT NOT NULL DEFAULT '',
				signature TEXT NOT NULL DEFAULT '',
				active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
				is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				CHECK (is_primary = 0 OR active = 1)
			);
			CREATE UNIQUE INDEX addresses_one_primary
				ON addresses(is_primary) WHERE is_primary = 1;

			CREATE TABLE folders (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL UNIQUE COLLATE NOCASE,
				created_at TEXT NOT NULL
			);

			CREATE TABLE conversations (
				id TEXT PRIMARY KEY,
				state TEXT NOT NULL DEFAULT 'inbox'
					CHECK (state IN ('inbox', 'archive', 'spam', 'trash')),
				follow_up INTEGER NOT NULL DEFAULT 0 CHECK (follow_up IN (0, 1)),
				folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				last_message_at TEXT NOT NULL
			);
			CREATE INDEX conversations_state_date
				ON conversations(state, last_message_at DESC);
			CREATE INDEX conversations_folder ON conversations(folder_id);

			CREATE TABLE messages (
				id TEXT PRIMARY KEY,
				delivery_key TEXT NOT NULL UNIQUE,
				conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
				direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
				header_message_id TEXT COLLATE NOCASE,
				in_reply_to TEXT COLLATE NOCASE,
				references_json TEXT NOT NULL DEFAULT '[]',
				from_address TEXT NOT NULL,
				to_json TEXT NOT NULL DEFAULT '[]',
				cc_json TEXT NOT NULL DEFAULT '[]',
				subject TEXT NOT NULL DEFAULT '',
				text_body TEXT NOT NULL DEFAULT '',
				html_body TEXT NOT NULL DEFAULT '',
				sent_at TEXT,
				received_at TEXT,
				unread INTEGER NOT NULL DEFAULT 0 CHECK (unread IN (0, 1)),
				source_storage_key TEXT NOT NULL,
				source_size INTEGER NOT NULL CHECK (source_size >= 0),
				source_sha256 TEXT NOT NULL,
				source_media_type TEXT NOT NULL DEFAULT 'message/rfc822',
				created_at TEXT NOT NULL
			);
			CREATE INDEX messages_conversation_date
				ON messages(conversation_id, received_at, sent_at, created_at);
			CREATE INDEX messages_header_message_id ON messages(header_message_id);

			CREATE TABLE message_receiving_addresses (
				message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
				address TEXT NOT NULL COLLATE NOCASE REFERENCES addresses(email),
				PRIMARY KEY (message_id, address)
			);

			CREATE TABLE attachments (
				id TEXT PRIMARY KEY,
				message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
				filename TEXT NOT NULL,
				mime_type TEXT NOT NULL,
				size INTEGER NOT NULL CHECK (size >= 0),
				storage_key TEXT NOT NULL,
				sha256 TEXT,
				content_id TEXT,
				disposition TEXT NOT NULL DEFAULT 'attachment'
					CHECK (disposition IN ('attachment', 'inline'))
			);
			CREATE INDEX attachments_message ON attachments(message_id);

			CREATE TABLE drafts (
				id TEXT PRIMARY KEY,
				conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
				from_address TEXT NOT NULL COLLATE NOCASE REFERENCES addresses(email),
				to_json TEXT NOT NULL DEFAULT '[]',
				cc_json TEXT NOT NULL DEFAULT '[]',
				bcc_json TEXT NOT NULL DEFAULT '[]',
				subject TEXT NOT NULL DEFAULT '',
				text_body TEXT NOT NULL DEFAULT '',
				html_body TEXT NOT NULL DEFAULT '',
				updated_at TEXT NOT NULL
			);
			CREATE UNIQUE INDEX drafts_one_per_conversation
				ON drafts(conversation_id) WHERE conversation_id IS NOT NULL;

			CREATE TABLE inbox_settings (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				writing_style TEXT NOT NULL DEFAULT ''
			);
			INSERT INTO inbox_settings (id) VALUES (1);
		`,
	},
	{
		version: 2,
		sql: `
			CREATE TABLE push_subscriptions (
				endpoint TEXT PRIMARY KEY,
				expiration_time INTEGER,
				p256dh TEXT NOT NULL,
				auth TEXT NOT NULL,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL
			);
		`,
	},
	{
		version: 3,
		sql: `
			CREATE VIRTUAL TABLE message_search USING fts5(
				message_id UNINDEXED,
				conversation_id UNINDEXED,
				from_address,
				recipients,
				subject,
				body,
				tokenize = 'unicode61 remove_diacritics 2',
				prefix = '2 3 4'
			);

			INSERT INTO message_search (
				message_id, conversation_id, from_address, recipients, subject, body
			)
			SELECT
				id,
				conversation_id,
				from_address,
				to_json || ' ' || cc_json,
				subject,
				text_body || ' ' || html_body
			FROM messages;

			CREATE TRIGGER messages_search_insert AFTER INSERT ON messages BEGIN
				INSERT INTO message_search (
					message_id, conversation_id, from_address, recipients, subject, body
				) VALUES (
					NEW.id,
					NEW.conversation_id,
					NEW.from_address,
					NEW.to_json || ' ' || NEW.cc_json,
					NEW.subject,
					NEW.text_body || ' ' || NEW.html_body
				);
			END;

			CREATE TRIGGER messages_search_delete AFTER DELETE ON messages BEGIN
				DELETE FROM message_search WHERE message_id = OLD.id;
			END;
		`,
	},
	{
		version: 4,
		sql: `
			INSERT OR IGNORE INTO folders (id, name, created_at)
			VALUES
				('jobs', 'Jobs', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
				('other', 'Other', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

			UPDATE conversations
			SET folder_id = CASE
				WHEN EXISTS (
					SELECT 1
					FROM messages message
					JOIN message_receiving_addresses recipient
						ON recipient.message_id = message.id
					WHERE message.conversation_id = conversations.id
						AND recipient.address IN (
							'hello@rodrigouroz.com',
							'hola@rodrigouroz.com'
						)
				) THEN NULL
				WHEN EXISTS (
					SELECT 1
					FROM messages message
					JOIN message_receiving_addresses recipient
						ON recipient.message_id = message.id
					WHERE message.conversation_id = conversations.id
						AND recipient.address = 'jobs@rodrigouroz.com'
				) THEN (SELECT id FROM folders WHERE name = 'Jobs')
				ELSE (SELECT id FROM folders WHERE name = 'Other')
			END
			WHERE folder_id IS NULL
				AND EXISTS (
					SELECT 1 FROM messages message
					JOIN message_receiving_addresses recipient
						ON recipient.message_id = message.id
					WHERE message.conversation_id = conversations.id
				);
		`,
	},
];

export function applyInboxMigrations(storage: DurableObjectStorage): void {
	const sql = storage.sql;
	sql.exec("PRAGMA foreign_keys = ON");
	sql.exec(`
		CREATE TABLE IF NOT EXISTS inbox_schema_migrations (
			version INTEGER PRIMARY KEY,
			applied_at TEXT NOT NULL
		)
	`);

	for (const migration of inboxMigrations) {
		const applied = sql
			.exec<{ version: number }>(
				"SELECT version FROM inbox_schema_migrations WHERE version = ?",
				migration.version,
			)
			.toArray()[0];
		if (applied) continue;

		storage.transactionSync(() => {
			sql.exec(migration.sql);
			sql.exec(
				"INSERT INTO inbox_schema_migrations (version, applied_at) VALUES (?, ?)",
				migration.version,
				new Date().toISOString(),
			);
		});
	}
}
