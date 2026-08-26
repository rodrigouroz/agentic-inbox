# Accept only active addresses

V2 will not behave as an implicit catch-all. The email handler may receive domain traffic from Cloudflare Routing, but it accepts and stores a Message only when at least one SMTP envelope recipient is an active Address in the Inbox; unknown or inactive recipients receive an explicit SMTP rejection rather than a successful delivery followed by a silent drop.
