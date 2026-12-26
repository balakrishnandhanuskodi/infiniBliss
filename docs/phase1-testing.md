# Phase 1: set up and test

## 1. Run the SQL (once)
Supabase → SQL Editor → paste all of `supabase/migrations/20261226000000_people_rm.sql` → Run.
Do **not** run anything from `supabase/tests/` on production.

## 2. Make yourself Admin (if not already)
```sql
update public.accounts set role = 'admin'
where id = (select id from auth.users where phone = '919962077899');
```

## 3. Get the app
```bash
cd ~/Development/infiniBliss && git pull && cd apps/mobile && npx expo start
```
Optional: set `EXPO_PUBLIC_APP_LINK=<store or download link>` in `apps/mobile/.env` so invites include it.

## 4. Test script (two phones, or one phone + the web version)
| # | Who | Steps | Expected |
|---|---|---|---|
| 1 | Admin | Inbox → **Admin** | People list, "Needs RM", "RM reviews", "Programs" tiles |
| 2 | Admin | Programs → Add program (e.g. HDB December 2026, 2026-12-10) | Appears with 0 participants |
| 3 | Second phone (new number) | Sign in | "Let's get you connected": enter name, choose **I'm not sure** |
| 4 | Admin | Needs RM → that person → Role → **Relationship Manager** | They're now an RM, gone from Needs RM |
| 5 | RM (second phone, reopen app) | Inbox → **My contacts** → Add contact | Contact created as *Invited*; **Send invite** opens the share sheet |
| 6 | RM | Add a tag and a note | Shown; private to this RM |
| 7 | RM | Add a number that already belongs to another RM | "Already registered with another RM", no name shown; **Ask Admin to review** |
| 8 | Admin | RM reviews | The request, with who currently has the number |
| 9 | Admin | Open a contact → choose another RM → reason → Transfer | History updated; old RM no longer sees them |
| 10 | Invited person | Signs in with the invited number | Goes straight to the inbox (no RM choice), card shows their RM |
| 11 | Anyone | Profile | Account Number shown here only (not in member lists) |
