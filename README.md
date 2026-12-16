# Centralized Recruitment Assessment Platform

A standalone Next.js 15 + React 19 frontend prototype for a centralized recruitment assessment platform. This repository is intentionally separate from CDD Doc Portal.

## Phase 1 scope

- HR Workspace: overview, candidates, assignments, results/evaluation, test library, job mapping, reports, user access.
- Candidate Portal: assigned assessments, assessment history, demo timed assessment flow.
- Line Manager Workspace: overview, pending manual reviews, test explorer.
- Mock data only. Actions are local UI simulations and are not persisted.

## Requirements

- Node.js 20.9+
- npm

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Supabase (Phase 2)

Copy `.env.example` to `.env.local` and add the project URL and publishable/anon key when the backend phase begins. No Supabase connection is initialized in Phase 1.

## Important prototype limitations

- Candidate invitation emails are simulated.
- Countdown display is illustrative; no secure server-side timer exists yet.
- Demo test submission and manual evaluation are not persisted.
- Authentication, authorization, RLS, audit logging, file storage, notifications, and exports are not connected.
- Sample candidate identities, metrics, scores, and assessment content are fictional.

## Suggested next steps

1. Review UX and confirm HR / Candidate / Line Manager journeys.
2. Finalize assessment data model and permission matrix.
3. Add Supabase schema, Auth, Storage and RLS.
4. Implement server-authoritative attempts, scoring and immutable test versions.
5. Add email delivery and reporting/export.
