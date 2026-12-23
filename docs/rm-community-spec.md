# infiniBliss – RM Community Platform: Functional Spec (v0.1, draft)

Source: *infiniBliss – proposed approach* (Word document, 23 Dec 2026) + decisions confirmed the same day.
Builds on [identity-and-accounts.md](identity-and-accounts.md) and [circles-and-chat.md](circles-and-chat.md).
Status: **for review – nothing in this document is implemented yet.**

## 1. What we are building
A **community + relationship management** app, not a WhatsApp copy. Three independent pillars on one central identity:

| Pillar | Question it answers | Owner |
|---|---|---|
| **Contacts** | Who are my seekers? | Each RM (private address book) |
| **Groups** | Which seekers talk with each other? | RM or Admin who created the group |
| **Broadcast** | Which seekers receive my announcement? | Each RM, to own contacts only |

Plus **1-to-1 chat** (RM ↔ own seekers), **Admin** (users, RMs, programs, transfers, reports, cost panel) and **Moderator** (permissions to be defined later).

## 2. Confirmed decisions (23 Dec 2026)
| # | Topic | Decision |
|---|---|---|
| D1 | Seeker–RM ownership | **Single** primary RM at a time; full ownership history kept. |
| D2 | Contact visibility | RM sees **own contacts only**; Admin sees all. Enforced in the database. |
| D3 | Ownership permanence | A contact stays with the RM who added/was assigned them **until an Admin transfers it**. Seeker picking another RM never changes it. |
| D4 | RM change requests | **None** for seekers or RMs. Only Admin reassigns. |
| D5 | Group creation | **RMs and Admins** create groups. Names/categories are free text at the creator's discretion (HDB, MSD, TAT… are examples). |
| D6 | Group posting rules | **Per-group settings chosen at creation**, WhatsApp-style (see §6.2). |
| D7 | Broadcast channels | **In-app + push only.** No SMS or email for broadcasts. |
| D8 | Seeker ↔ seeker private chat | **Not allowed.** Seekers chat with their RM and in their groups only. |
| D9 | Identity | Mobile number (E.164, with country code) **unique across the platform**, enforced in the database. **Account Number** remains the permanent ID, shown **on the profile page only**. Mobile changes need OTP verification and are logged. |
| D10 | Launch data | One-time **import** of each RM's confirmed contact list and programs directly into the database. |
| D11 | Programs | Admin maintains a **Program/Event master** (name, dates, year…); participation is mapped to seekers. |
| D12 | Invitations | RM can invite by **SMS, WhatsApp (WATI), email, or sharing a link**; messages explain how the link works. |
| D13 | Broadcast media | Text, images, PDFs first; video later. **Limits + cost panel** for Admin/Moderator. |
| D14 | Moderator scope | **Open** – revisit later. |
| D15 | Delivery team | Built in this repository (owner + Claude). |
| D16 | Scale | ~30 now, growing to ~100 (see open question Q1). |

## 3. Roles and permissions (single source of truth)
| Capability | Admin | RM | Seeker | Moderator |
|---|---|---|---|---|
| Create RM / staff accounts, set roles | ✅ | – | – | open |
| View all people and RMs | ✅ | own contacts | own profile | open |
| Add contact (invite) | ✅ (any RM) | ✅ → assigned to self | – | open |
| Bulk import contacts / participants | ✅ | later (own) | – | open |
| Transfer seeker to another RM | ✅ (reason required) | – | – | open |
| Maintain programs master, map participation | ✅ | view own contacts' participation | – | open |
| Private RM notes and tags | – | ✅ own | – | – |
| Create group | ✅ | ✅ | – | open |
| Add members to a group | ✅ anyone | own contacts (see Q2) | per group setting | open |
| Post in a group | per group setting | per group setting | per group setting | open |
| Remove any message / member in a group | ✅ | in groups they admin | – | open |
| 1-to-1 chat | ✅ | own contacts | own RM only | open |
| Broadcast | ✅ (scope TBD) | own contacts only | – | open |
| Reports | all | own activity | – | open |
| Cost panel (storage/media) | ✅ | – | – | ✅ view |

## 4. Identity and data model (logical)
Existing tables stay: `accounts` (UUID, Account Number, role, status), `profiles`, `devices`, `audit_log`, `circles`, `circle_members`, `messages`.

| New / changed | Purpose | Key fields & rules |
|---|---|---|
| `people` | Central person record, **exists before registration** (invited contacts) | id, `mobile_e164` **unique**, name, email, city, status (`invited`/`registered`/`inactive`), `account_id` (null until they register), created_by, created_at |
| `rm_assignments` | Ownership + history | person_id, rm_account_id, assigned_at, assigned_by, reason, ended_at. **Exactly one open row per person** (partial unique index). |
| `rm_contact_notes` | RM-private notes | person_id, rm_account_id, note, created_at |
| `tags`, `person_tags` | RM-private segmentation | tag owned by an RM; many per person |
| `programs` | Admin master | name, type/category, start/end date, year, location/mode, status |
| `program_participants` | Participation | program_id, person_id, status (registered/attended), source |
| `invites` | Invitation tracking | person_id, channel (sms/whatsapp/email/link), sent_by, sent_at, token, opened/registered_at |
| `circles` → **groups** | Add settings + image + category | `who_can_send` (all / admins), `who_can_edit_info`, `who_can_add_members`, `show_member_list`, image, category, archived_at |
| `circle_members.role` | host → **group admin** (can be several) | |
| Direct chats | 1-to-1 RM ↔ seeker | a conversation of kind `direct` with exactly two members |
| `broadcasts`, `broadcast_recipients` | Campaign + per-person delivery | status: queued / sent / delivered / read / failed / opted-out; scheduled_at; recipient filter snapshot |
| `attachments` | Media | type, size, storage path, uploader → feeds the cost panel |
| `push_tokens` (extend `devices`) | Push delivery | Expo push token per device |

**Database rules (from the approach doc, all enforced server-side):** unique mobile; one open RM assignment; RM access to contacts/broadcasts limited by row-level security; concurrent adds of the same number cannot create two owners.

## 5. Workflows
### 5.1 RM adds a contact
1. RM → Contacts → Add: name, mobile (mandatory), email, program/tags (optional).
2. System normalises the number (+country code) and checks the central table:
   - **new** → person created (status *invited*), assigned to this RM, invite offered;
   - **already this RM's** → open the existing contact;
   - **owned by another RM** → "This mobile number is already registered with another Relationship Manager." No name or details revealed; option **"Ask Admin to review"** (creates an Admin task).
3. RM sends the invite via SMS / WhatsApp / email / share link (D12).

### 5.2 Seeker self-registers
1. Enters mobile → OTP verified.
2. **Existing person** (imported or invited) → account linked; RM unchanged; Account Number issued.
3. **New person** → enters name/details → picks their RM from the list of active RMs, or **"I'm not sure"** → Admin allocation queue (see Q5).
4. RM gets a "new registration" notification.

### 5.3 Admin transfers a seeker
Search seeker → current RM → Change RM → choose new RM + reason → confirm. Old row closed, new row opened, both RMs notified, audit logged. Past chats stay readable per retention rules; future access follows the new RM.

### 5.4 RM deactivated
Admin must reassign that RM's seekers (bulk transfer) before or during deactivation.

### 5.5 One-time launch import (D10)
Per RM: confirmed CSV (name, mobile with country code, email, city, programs) → validated (duplicates, number format, cross-RM conflicts reported) → loaded into `people` + `rm_assignments` + `program_participants`. Conflicts resolved by Admin before go-live.

## 6. Groups
### 6.1 Creation
RM or Admin → New group → name, description, image, category (free text) → settings (§6.2) → add members (RM: own contacts; Admin: anyone, Excel, or filters such as "participants of program X") → publish.
Group membership never changes RM ownership; removing someone from a group leaves their contact and RM untouched.

### 6.2 Group settings (chosen at creation, editable by group admins)
| Setting | Options | Default |
|---|---|---|
| Who can send messages | All members / Only group admins | All members |
| Who can edit group info | All members / Only group admins | Only group admins |
| Who can add members | Only group admins (members never add others) | Only group admins |
| Members can see member list | Yes (names only, never numbers) / No | Yes |
| Group admins | Creator + chosen members | Creator |

Join codes from v1 are retired for seekers (members are added by the group's admins).

## 7. Broadcast
RM → New broadcast → title → recipients (all my contacts, selected contacts, an existing group's members who are my contacts, by program, by tag, by status) → compose (text, image, PDF; video later) → preview with **recipient count** → send now or schedule → delivered through a server-side queue with retries → per-recipient status.
Each recipient receives it as an individual in-app message + push; recipients never see each other. Templates, duplicate, recurring schedule, cancel, retry failed = Phase 4.
Platform limits: per-RM daily caps, attachment size caps, abuse reporting.

## 8. Admin
Users (search, add, assign RM, deactivate/suspend), RM management (counts, activity, bulk reassign), programs master + participation import, groups (all), broadcast monitoring, reports (RM-wise distribution, registered vs invited, group membership, engagement), **cost panel** (storage by media type, per RM/group, video cost estimate), audit log viewer, "Not sure" allocation queue, ownership-conflict reviews.

## 9. Keep / change / new vs. current build
| Keep | Change | New |
|---|---|---|
| OTP login, Account Number, roles, audit log, RLS approach | Account Number shown on profile only (remove from member lists) | `people`, RM assignments + history, notes, tags |
| Group chat, live updates, unread counts, message removal | Circles → groups with §6.2 settings; RM **and** Admin create; members added by group admins; join codes retired | Programs master + participation |
| send-sms OTP hook (MSG91) | "RM Connect" circles → 1-to-1 RM chat | Invites (SMS/WATI/email/link), Broadcast, push notifications, attachments + cost panel, Admin screens |

## 10. Phases
| Phase | Scope | Depends on |
|---|---|---|
| **1 – Foundation** | `people`, unique mobile, RM assignment + history, RM Contacts (add, search, notes, tags), self-registration with RM selection + "Not sure" queue, Admin: users/RMs/transfer, programs master, launch import tooling, invite by **share link** | – |
| **2 – Groups & chat** | Groups with settings, add from contacts/filters, 1-to-1 RM chat, Account Number display change | Phase 1 |
| **3 – Push & Broadcast** | Push notifications, broadcast (text/image/PDF), scheduling, delivery status, attachment limits | **Apple Developer + Google Play accounts and a development build** (push doesn't work in Expo Go on iPhone) |
| **4 – Invites & Admin depth** | SMS / WATI / email invites, reports, cost panel, broadcast templates/recurring/retry | DLT invite template, WATI template, email sender |
| **5 – Later** | Video, Moderator permissions (D14), automation (auto-groups from programs, follow-up reminders), analytics | – |

## 11. Acceptance tests (from the approach doc, extended)
| ID | Scenario | Expected |
|---|---|---|
| TC01 | RM A adds a new number | Assigned to RM A, status invited |
| TC02 | RM B adds the same number | Generic "already registered" message; no second owner; can ask Admin |
| TC03 | Invited seeker registers | Linked to existing person; RM A kept |
| TC04 | New seeker registers, picks RM A | RM A assigned |
| TC05 | New seeker picks "Not sure" | Lands in Admin queue, no RM |
| TC06 | Admin transfers A → B | History row closed/opened; B sees contact, A no longer does |
| TC07 | RM deactivated | Admin bulk-reassigns before contacts are orphaned |
| TC08 | RM A queries RM B's contacts via API | Denied by database rules |
| TC09 | Two RMs add the same number simultaneously | Exactly one owner |
| TC10 | Seeker tries to message another seeker privately | Not possible |
| TC11 | "Only admins can send" group | Member's send rejected server-side |
| TC12 | Broadcast to "program X participants" | Only the RM's own contacts in program X receive it |

## 12. Open questions (to fold into v0.2)
| # | Question | Proposed default |
|---|---|---|
| Q1 | "30 now, 100 later": RMs or seekers? Largest expected group size? | – |
| Q2 | When an RM creates a group, may they add only **their own contacts**, or seekers of other RMs too? | Own contacts only; Admin creates cross-RM groups |
| Q3 | "Account Number can shutter in display": show it **only on the profile page**, and hide it everywhere else? | Yes |
| Q4 | What does a seeker see in the RM list at registration: name only, or name + photo + city? | Name + photo |
| Q5 | Keep the **"I'm not sure"** option that sends new seekers to an Admin queue? | Yes |
| Q6 | Programs master fields: name, category, start/end date, year, location, online/offline – anything else? | As listed |
| Q7 | Invites at launch: start with **share link** (free, no approvals), add SMS/WATI/email in Phase 4? | Yes |
| Q8 | Can a seeker leave an RM-created group themselves? Mute it? | Leave: yes; mute: yes |
| Q9 | Broadcast replies: can a recipient reply (goes to 1-to-1 chat with their RM) or is it read-only? | Reply into 1-to-1 chat |
| Q10 | Does Admin also broadcast to everyone (organisation announcements)? | Yes, Admin to all |
