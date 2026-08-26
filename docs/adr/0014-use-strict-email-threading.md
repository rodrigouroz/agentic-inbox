# Use strict email threading

V2 will join Messages into a Conversation only through standard `Message-ID`, `In-Reply-To`, and `References` relationships. The current subject-and-sender fallback can merge unrelated correspondence and will be removed; when reliable threading headers are absent, a new Conversation is safer than an incorrect merge.
