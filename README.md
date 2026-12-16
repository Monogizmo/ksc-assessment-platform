# Centralized Recruitment Assessment Platform

Next.js 15 + React 19 frontend for the Recruitment Assessment Platform.

## Current implementation status

### Connected foundation
- Supabase email/password sign-in (no OTP flow).
- Supabase SSR cookie handling and session refresh middleware.
- Server-side profile status and role checks before entering protected routes.
- HR workspace route restricted to active `HR_ADMIN` and `RECRUITER` accounts.
- Line Manager route checks the `LINE_MANAGER` role.
- Sign-out action.
- No public sign-up or role self-assignment UI.

### Still prototype / not production functionality
- The HR workspace content is still based on fictional mock data.
- Candidate invitations, assessment assignment, evaluation, scores, reports and exports are simulated in the browser.
- Candidate portal and candidate delivery are not connected.
- Line Manager page currently confirms access only; its workflow is not yet implemented.
- User Access page is a visual prototype and does not yet manage Supabase users or roles.
- No email notifications are sent.

## Requirements
- Node.js 20.9+
- npm

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local`.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` using the project's Supabase values. Never put a service-role key in a browser environment variable.
4. Start the app:
   ```bash
   npm run dev
   ```
5. Open http://localhost:3000.

## Supabase account provisioning

- Disable public user sign-ups in Supabase Auth settings.
- Create each user through a trusted admin provisioning process (initially via Supabase Dashboard).
- The database trigger creates a `profiles` row with `PENDING` status.
- An authorized HR Admin must activate the profile and assign the appropriate row in `user_roles` before the account can enter a workspace.
- Do not store passwords in application tables, source files, or environment variables.

## Important security notes

- UI route checks are not a replacement for RLS. All data access must continue to be protected by database policies.
- Do not expose the Supabase service-role key to the browser.
- The `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is intended for client use; database access remains governed by authentication and RLS.
- Before production, test each role with separate accounts and verify denied access as well as permitted access.
