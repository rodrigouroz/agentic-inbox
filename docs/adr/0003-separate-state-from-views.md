# Separate conversation state from derived views

The current schema models Inbox, Archive, Sent, Drafts, and Trash as mutually exclusive folders, which cannot represent an archived Conversation that also contains sent Messages. Conversation lifecycle will therefore be stored independently as Inbox, Archive, or Trash, while Sent, Drafts, and Search become derived views over retained Messages and Drafts; optional custom Folders remain independent organization.
