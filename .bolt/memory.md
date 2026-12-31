# Project memory

## Product intent & audience

- Product: **NABH SATHI** — enterprise healthcare SaaS for hospital NABH accreditation compliance (modules: tasks with Messenger-style UX, NABH modules, certificates, CAPA, audits, reports, dashboard, employee/user management).
- Multi-hospital (multi-tenant) platform; users belong to a hospital via validated membership.
- Target users: hospital administrators (M.D., Super Admin), department heads (HOD), staff, plus operational/compliance roles.
- Current focus: secure access-code-gated registration flow, role hierarchy management, and full PWA readiness.

## Brand personality & voice

- Professional, trustworthy, compliance-oriented healthcare tone.
- Official NABH SATHI branding; logo must never be redesigned, replaced, distorted, or swapped for generic hospital imagery or emoji.

## Visual design & UX direction

- Premium enterprise healthcare SaaS aesthetic; brand colors: **blue, white, red for critical alerts**; white background for PWA.
- Registration flow UX sequence (non-negotiable): Access Code Page → Verify → Registration Page → Create Account → Login. Registration form must be hidden before verification; no manual admin approval after verification.
- Access Code Page: simple, focused, uncluttered. Registration Page: clear validation, useful error messages.
- Install App option: native browser prompts where supported; iOS Add to Home Screen instructions; detect already-installed apps; do not re-prompt after dismissal.
- Fully responsive: desktop, tablet, mobile. PWA launches in standalone mode.
- Logo placement: login, access code, registration, sidebar, branding spots; icon as favicon, Apple touch icon, PWA/desktop install icons.

## Decisions, constraints & rationale

- Stack: Vite + React; Supabase Auth is the existing auth implementation — reuse it wherever possible; never expose the Supabase service-role key in frontend.
- Role hierarchy (recommended initial counts, configurable — not hardcoded limits): M.D. ×1 (highest authority, controls admin access + hospital-wide config), Super Admin ×2, HOD (1+ per department), Staff (unlimited subject to configurable limits).
- Operational roles (multiple allowed per employee): NABH Coordinator, Quality Executive, Internal Auditor, Fire Safety Officer, Infection Control Officer, Biomedical Waste Coordinator. Operational roles must never confer M.D./Super Admin privileges; prevent self-promotion and privilege escalation; preserve role history and assignment audit logs.
- Access-code security model: server-side validation, short-lived single-use registration authorization with atomic (transactional, concurrency-safe) redemption, expiry fields, usage counters, email uniqueness, rate limiting, email verification where configured, RLS policies, audit logging; block direct-URL registration without verification; prevent cross-hospital membership/role tampering via API.
- Access-code workflow: admins generate codes in-app (Employees/Administration → Access Code Management), selecting role, department, expiry, usage limit; raw code shown once. New users enter the code on the Access Code page. As of last turn, the secure access-code table and management screen were **not yet active**; users were told not to put codes in Supabase/.env manually.
- PWA: valid manifest (name/short name "NABH SATHI", standalone, theme color, white background, scope/start URL, correct icons incl. generated sizes from supplied originals), service worker with offline fallback and caching strategies; app shell and safe static assets only — never cache sensitive records, evidence, certificates, authenticated responses, or user-specific data; never report DB success while offline; show network status, preserve safe unsaved input, sync on reconnect with conflict handling.
- Database: audit existing schema first; reuse equivalent tables, add only missing structures (access codes, code usage, registration authorizations, hospital memberships, role/department assignments, registration audit logs) with FKs, unique constraints, indexes, RLS, secure functions; no duplicate tables, no data deletion.
- Work in controlled phases (audit → access code management → code-gated registration → roles/hierarchy → PWA/logo → security/regression testing) with per-phase reports: files, components, migrations, RLS, features, tests actually executed, build/TS results, outstanding errors, external config needed. Never claim untested pass or production readiness.
- Supplied logo/app icon assets exist in the project; must use exact originals — if not found, report and ask for location, never silently substitute.

## Open questions & assumptions

- Exact location and integrity of the supplied NABH SATHI logo/icon assets (must be located before PWA phase; report rather than substitute).
- Which database structures already exist vs. need creation (Phase 1 audit pending).
- Prior turn reported the secure access-code table and admin management screen as inactive — implementation status of the access-code flow needs verification this turn.
- Testing must be genuinely executed (27 enumerated scenarios); results not yet recorded.