# Identity & Accounts — Design

Status: **Agreed in principle** (open items at the bottom).
Platforms: iOS, Android, Web — built with Expo (React Native + web) on Supabase.

## 1. Three layers of identity

| Layer | What it is | Visible to | Changes? |
|---|---|---|---|
| **Internal ID** | UUID created by Supabase Auth (`auth.users.id`). Every table references this. | Nobody (database only) | Never |
| **Account Number** | Public, human-readable number assigned once at sign-up. | User, RMs, Moderators, Admins, support | Never |
| **Login methods** | Verified mobile numbers, emails, and later Google / Apple / passkeys, linked to the account. | User (own), Admin | Any time, after verification |

Changing a mobile number or email only changes a login method. The account,
Account Number, history, circles and role stay the same.

## 2. Account Number

Format: `IB` + 10 digits, displayed `IB 4821 593 067`, stored `IB4821593067`.

- First 9 digits **random** (not sequential), 10th digit a **Luhn check digit**.
- Contains **no personal data** (no phone digits, birth date, city code).
- Digits only: easy to dictate over the phone, numeric keypad friendly.
- Generated server-side, unique constraint, retry on collision.
- **Never reused.** On account deletion it is retired (kept with no personal data).
- **Not a credential.** Knowing an Account Number never logs anyone in, and
  support must verify the person (OTP to a linked login method) before acting.

## 3. Login methods (the "freedom to change" part)

Supabase Auth allows per account: **one mobile + one email**, plus optional linked
Apple / Google sign-ins. Mobile OTP is the primary login; email is the backup.
Rules:

1. **At least one** verified login method must remain at all times.
2. **Add** a new mobile/email → OTP sent to it → linked only after the code is entered.
3. **Remove or replace** a method → the person must first prove it is them with a
   *different* method they still hold, or a recent login (re-verification).
4. Every add/remove is **notified** to all remaining methods ("Your mobile was
   changed. Not you? …").
5. A newly added method gets a short **cooling-off period** (e.g. 24 h) before it
   can be used to remove other methods. Limits SIM-swap / account takeover damage.
6. **Lost everything** (old phone and email both gone) → assisted recovery by an
   Admin: identity check, then Admin links a new method. Logged in the audit trail.
7. A mobile/email can belong to **only one account** at a time.

Profile details (name, photo, city, etc.) are separate from login methods and can
be edited freely without verification.

## 4. Devices (instead of device / advertising IDs)

We never use IDFA, Android Advertising ID, IMEI or hardware IDs.
Each app install instead gets:

- a **session** (Supabase refresh token) after login, and
- a **device record** we create: random ID, platform, app version, push token,
  last-seen time.

The user sees "Logged-in devices" in settings and can sign out any of them.
Deleting the account or signing out removes the device record and push token.

## 5. History survives login-method and device changes

All content belongs to the **Internal ID**, never to a mobile number, email or device.

- Messages, circle memberships, media, voice notes, documents, call logs and
  notifications are stored **on the server** (Supabase Postgres + Storage),
  keyed by the Internal ID.
- The phone only keeps a **cache** for speed and offline viewing.
- Changing mobile/email → nothing moves; the account is the same.
- New phone (same or new number) → log in with any linked method → history
  downloads from the server. No manual backup/restore.
- Other members are unaffected: they see the same name and photo. Mobile numbers
  and emails are **never shown** to other users.
- **Calls:** a call log (who, when, duration, circle) is kept. Audio/video is not
  recorded unless a recording feature is added later, with clear consent.
- **Encryption (decided):** encrypted in transit (TLS) and at rest, **not
  end-to-end**, so Moderators can review reported content and history restores
  without key backups.
- **Deletion** (not number change) is the only event that removes history: the
  user's personal data is erased; messages they sent in circles stay but show
  the author as **"Former member"** (no name, no photo).

## 6. Roles

`seeker` (end user), `rm` (relationship manager), `moderator`, `admin`.
Stored on the account, enforced by database Row Level Security, not just in the UI.
One primary role per account initially; can extend to multiple later.
Everyone signs up as `seeker`. **Only Admins** grant `rm`, `moderator` or `admin`
(`admin_set_role`, audited). The first Admin is set once manually in the database.

## 7. App-store & compliance requirements

- **Account deletion** in-app (Apple 5.1.1(v), Google Play) plus a web deletion page.
  Personal data erased; Account Number retired; legally required records retained
  and stated in the privacy policy.
- **Sign in with Apple** required if any third-party social login (e.g. Google) is offered.
- Apple "Hide My Email" relay addresses are valid emails; identity never depends on email.
- **Reviewer test login:** a test mobile number with a fixed OTP.
- **Privacy label / Data Safety:** Account Number declared as "User ID", app
  functionality, linked to identity, not used for tracking.
- **India:** SMS OTP needs TRAI DLT registration (start early; WhatsApp OTP as
  alternative). DPDP Act 2023 consent at sign-up.

## 8. OTP delivery (global users)

User base: about **90% India, 10% other countries**.

**Who owns the OTP (recommended):** Supabase Auth generates and verifies the code;
MSG91 only delivers it (Flow API with our code in the DLT template's variable; WhatsApp
outside India). We do **not** use the MSG91 OTP Widget, which would verify OTPs
itself and force a second, custom login bridge into Supabase.

Supabase generates the OTP; a **Send SMS hook** (Supabase Edge Function) decides
how to deliver it, routed by the phone's country code:

| Phone number | Primary | Fallback |
|---|---|---|
| India (+91) | SMS via **MSG91**, DLT-registered on **Vilpower**, sender ID **INFTSM** | WhatsApp |
| Other countries | WhatsApp OTP (authentication template via Twilio or Meta WhatsApp Cloud API) | SMS via a global provider (e.g. Twilio) |
| Any | Email OTP (free) is always available as backup login | — |

- **Fraud control (SMS pumping):** country allowlist (only countries we serve),
  per-number and per-IP rate limits, CAPTCHA before sending OTP.
- **Sender registration:** many countries (US, UAE, Saudi Arabia, etc.) require
  registered sender IDs or templates; India requires DLT. Register before launch.
- **Autofill:** OTP message formatted for iOS one-time-code autofill, Android SMS
  Retriever (app hash) and web OTP (`@domain #code`).
- **India DLT:** the OTP message text must match the approved template exactly.
  Template (one variable, the code): `{#var#} is your infiniBliss verification code. Do not share it with anyone. - infinitheism`
  In MSG91 the same text uses `##var1##` in place of `{#var#}`; the send-sms
  function fills it via MSG91's Flow API (`MSG91_OTP_VAR`, default `var1`).
  Until it is approved, the existing DLT-verified template
  `infinitheism_portal_login_v1` can be used for testing. iOS autofill works
  with this; Android one-tap autofill (app hash) can be added with a second
  template later.
- **Recommended start:** MSG91 for everything (India SMS + WhatsApp/international
  SMS for the 10% outside India), so there is one provider, one dashboard, one
  bill. Add Twilio later only if delivery or price in some country is poor.
- **Cost:** India SMS is very cheap; international SMS varies widely by country,
  which is why WhatsApp and email are preferred outside India.

## 9. Implementation

- Schema: `supabase/migrations/20261121000000_identity.sql`
  (`accounts`, `profiles`, `devices`, `audit_log`, Account Number generation,
  role helpers, Row Level Security).
- Local test: `supabase/tests/run-local.sh` (plain Postgres with a stub `auth` schema).

## 10. Open items

- Supabase project: owner is creating it (Mumbai `ap-south-1`) and will share the project ref.
- Country list for OTP allowlist; global WhatsApp/SMS provider (MSG91 vs Twilio). India: MSG91 + Vilpower DLT (decided).
- Seekers self-register (assumed) vs invited by RMs.
