# FamilyCradle

FamilyCradle is a mobile-first shared baby journal PWA for parents and caregivers. The product requirements and current implementation decisions are in [docs/BRD.md](docs/BRD.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

## Requirements

- Node.js 24 LTS
- npm 11
- A Turso development database and token for the API
- A Gmail SMTP account with a Google App Password for account emails

## Local setup

1. Copy `.env.example` to `.env` and fill in the development service credentials. Do not commit `.env`.
2. Install dependencies with `npm ci`.
3. Apply the committed database migrations with `npm run db:migrate`.
4. Start the frontend and API with `npm run dev`.

The frontend is served by Vite at `http://localhost:5173`; `/api`, `/healthz`, and `/readyz` are proxied to Express on port 8080. The backend requires the configured Turso database, Better Auth secret, and email settings; it reports invalid or missing configuration on startup rather than using fake credentials. `AI_API_KEY` is optional for startup and must be configured as a server-side secret to enable AI-generated insights. The default OpenRouter model is `openai/gpt-6-luna`; override it with `AI_MODEL` if needed.

Production must set `TRUSTED_PROXIES` to the actual ingress proxy IPs/CIDRs so Better Auth can derive client IPs safely for rate limiting.

## Commands

| Command                | Purpose                                     |
| ---------------------- | ------------------------------------------- |
| `npm run dev`          | Start the web and API workspaces            |
| `npm run build`        | Build all workspaces                        |
| `npm run typecheck`    | Type-check all workspaces                   |
| `npm run lint`         | Run ESLint                                  |
| `npm test`             | Run workspace tests                         |
| `npm run format:check` | Check formatting                            |
| `npm run auth:schema`  | Generate Better Auth's Drizzle schema       |
| `npm run db:generate`  | Generate a Drizzle migration                |
| `npm run db:migrate`   | Apply migrations to the configured Turso DB |

The API provides Better Auth email/password endpoints at `/api/auth/*`, using email verification, password reset, database-backed rate limiting, and Gmail SMTP. Sign-in users can request a password reset; the emailed link opens a form to set a new password. Other `/api` requests require a valid session and return structured errors.

After creating an account or attempting to sign in with an unverified email, users can request another verification email. Verification and password-reset requests are limited to three per email per hour. Email delivery requires `SMTP_USER` and `SMTP_APP_PASSWORD`; use a Google App Password, not your Google account password. Set these as secrets in Cloud Run yourself.

The Phase 1.2 onboarding flow is available from **Open journal** in the web app. Users can create an account, verify their email, create or select a family, add a child profile, and create single-use caregiver or parent invites. Family and child management APIs enforce membership, parent permissions, optimistic child-profile versions, and soft deletion. Invite codes are shown once and expire after 72 hours.

Account deletion is available in Settings and requires password re-entry plus explicit confirmation. Better Auth removes the credentials and sessions; family records retain only an anonymized **Former member** attribution. Deletion is refused when the account is the last parent in an active family. The authenticated API has a database-backed limit of 300 requests per user per five minutes.

The Cloud Scheduler purge endpoint is `POST /internal/jobs/purge`. It verifies the Google OIDC token audience and service-account email before deleting expired family, child, and log data and audit rows past their retention period. Configure the scheduler with the same audience and service account as `INTERNAL_JOB_AUDIENCE` and `INTERNAL_JOB_SA_EMAIL`.

Push reminders are optional. Generate a VAPID pair with `npx web-push generate-vapid-keys`, then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a `VAPID_SUBJECT` (a `mailto:` contact or HTTPS URL) together in the server environment. Schedule `POST /internal/jobs/reminders` every five minutes using Google OIDC with the configured internal-job audience and service account. Users enable push per device in Family Settings; browser permission is requested only after they read the explanation and choose Enable. On iOS, install the PWA from Safari's Share menu using **Add to Home Screen** first. Reminders use the user's timezone when set, otherwise the family timezone, and can be hidden on the lock screen. Delivery depends on supported browser push services and should not be treated as a reliable or urgent alert channel.

Implementation status: account deletion, API rate limiting, purge and reminder job handlers, reminder preferences, and PDF report generation have repository code. VAPID secrets, Google Cloud Scheduler configuration, deployed Cloud Run changes, SMTP, external accessibility/audit checks, and release operations require environment or cloud access. Growth z-score helpers and imported reference seeds exist, but the data provenance and clinical validity of the imported workbook seeds have not been verified; they are presented as observational chart references, not diagnosis or official clinical standards. WHO reference cases and validation remain incomplete. The Phase 1 checklist in the BRD is a requirements record; checked operational items require deployment evidence and unchecked feature/test items should not be read as confirmed complete based on typechecking alone.

The Phase 1.3 logging core is available within the selected family: seven entry types, a day-filtered timeline with a daily summary, server-timed sleep/DBF/pumping sessions with pause/resume and DBF side switching, multi-child logging with deterministic sibling IDs, MPASI food catalog with allergen and reaction tracking, medicine history, audit history endpoints, and soft-delete recovery. Family delta sync is available through `GET /api/families/:fid/sync?since=<rev>`; the journal polls while open and refreshes when family changes arrive. Logging requires an active connection: failed writes are reported and are not queued for later replay. The installable PWA may cache its static app shell, but family data and edits are online-only. Apply the committed migrations with `npm run db:migrate` before using the log endpoints.

For sleep, choose **Still sleeping** to start a server-timed session, or **Already awake** to record start and wake-up times. Additional sleep details are optional. A timer's start time can be corrected after it is stopped.

Parents can choose a family-wide default child in family settings. The journal's child selector supports multiple children, and quick actions create a record for each selected child. If no default is set, the first active child is selected.

Family settings provide a timezone dropdown using the server's supported IANA timezones, including UTC and the family's existing timezone.

Forgotten sleep, breastfeeding, and pumping timers (including paused timers) are automatically finalized at 8 hours, 60 minutes, and 2 hours after their start, respectively. Their end times are estimates. This happens when the journal is open or next accessed; no background scheduler is needed, and no timer keeps Cloud Run awake by itself.

For DBF, record the minutes on each side after a feed, or choose **Feeding now** to start a server-timed session. Active sessions show each child's current side and offer switch, pause, resume, and finish controls.

The **AI insights** page provides a previous-week summary computed from journal entries (no AI), on-demand 14-day feeding/growth patterns, sleep routine ideas, and MPASI meal suggestions. AI generation only happens when a family member clicks a button and the family has AI consent enabled by a parent in family settings. OpenRouter calls are server-side, limited to 50 on-demand requests and 200 total calls per family per local day by default, cached for 24 hours, and sent only age/sex plus aggregated records and structured food data (never names, emails, identities, or free-text notes). Configure `AI_DAILY_ONDEMAND_LIMIT_PER_FAMILY` or `AI_DAILY_GLOBAL_LIMIT_PER_FAMILY` to change those defaults. Logged growth measurements may be described as trends; they are not compared with clinical standards or used for diagnosis. AI results include a medical-advice disclaimer and can be rated by family members. Configure `AI_API_KEY` before using AI generation; apply migrations with `npm run db:migrate`.

The Phase 2 growth LMS calculation core is not exposed to users. WHO reference data, its reuse terms, reference-case validation, charts, and clinical review are still required before growth analysis can be enabled.

The Wawasan / Insights tab lets family members record and view each child's growth measurements using the existing growth records API. It does not provide WHO growth analysis.

Growth views include a compact **Care handover** summary of the latest feed, sleep, diaper, and medicine records, showing the child, recorder, and time. When a medicine with the same name was recorded for a selected child in the last two hours, the app asks the user to check the history before continuing; this is a duplicate-entry caution, not a dosing recommendation.

From the growth view, parents and caregivers can download a doctor-visit PDF for up to 90 days of selected feeding, sleep, diaper, medicine, growth, and vaccine records. The optional note is included in the generated PDF only and is not stored by the app.

Riwayat / History opens on Linimasa / Timeline and also has a Pengukuran / Measurements view, where family members can edit or delete a child's recorded measurements. Editing preserves any attached photo; deleting a measurement permanently deletes its photo.

Wawasan also shows weight and length trends, including birth measurements where available, and the change between the latest two recorded values. Family members can add dated weight and length ranges provided by a clinician; the chart compares the last recorded measurement on that exact date with the range. Targets are shared with the family, can be removed and replaced, and are not interpolated across dates. Charts use Recharts and do not compare measurements with growth standards or provide medical assessments.

Chart tooltips show chronological age in completed calendar months and remaining days at each date, without prematurity adjustment.

An optional photo can be captured or selected when recording a growth measurement. The browser resizes and converts it to JPEG before saving it in the database with the measurement. Photos are available to active family members and can be opened from the measurement list or chart tooltip. The original file must be at most 20 MB; the stored image is limited to 300 KiB. Apply the database migrations before using this feature.

The charts also display selected sex-specific p3, p50 and p97 points for ages 0–2 years from Tables 3 and 4 of Pulungan et al., [Indonesian National Synthetic Growth Charts](https://actascientific.com/ASPE/ASPE-01-0006.php) (2018), shared under Creative Commons Attribution. A dashed green line connects the published p50 points as a visual guide; values between the points are not provided by the source. Approximate dates use chronological age and 365.25 days per year. The source calls the linear measurement height; the measurement method has not been verified. These population references are not targets or diagnoses and have not been clinically reviewed for this app.

Weight charts additionally use the imported `growth_standard_wfa_master.xlsx` reference seed for boys and girls at 0–13 weeks and 0–60 months. The workbook is retained as unverified observational guidance and is not presented as an official clinical standard or diagnosis.

Length and height charts use the imported `growth_standard_lhfa_master.xlsx` seed: recumbent length is used through 24 months and standing height from 24 to 60 months. Z-score bands and the median are visual guides only, use chronological age, and have not been clinically reviewed.
