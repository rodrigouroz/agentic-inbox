# Keep the modern React stack small

V2 will retain React, React Router, TanStack Query, TipTap, Tailwind, and useful Kumo primitives at current stable versions verified when implementation begins. Remote data belongs to TanStack Query, navigable state belongs to the URL, ephemeral interaction state remains local, and Zustand will be removed; no second UI kit, state machine, or global store will be added without a demonstrated need, while `docs/quality.md` defines the Checklist Design, accessibility, responsive, and React review gates for each shipped flow.
