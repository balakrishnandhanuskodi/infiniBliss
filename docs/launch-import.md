# Launch import: loading each RM's confirmed contacts

One-time setup before go-live (spec decision D10). Everything is done in the Supabase dashboard; no tools needed.

## Before you start
1. **Every RM has signed in to the app once** with their own mobile number and been made an RM.
   In the app: they sign in, enter their name, choose **"I'm not sure"**; an Admin then opens
   **Admin → Needs RM → their name → Role → Relationship Manager**.
   (Or in SQL: `select admin_set_role(id, 'rm') from auth.users where phone = '91XXXXXXXXXX';` run as an Admin,
   or `update public.accounts set role = 'rm' where id = (select id from auth.users where phone = '91XXXXXXXXXX');` in the SQL Editor.)
   RMs are matched by their mobile number, so this must exist first.
2. **Programs exist** (in the app: **Admin → Programs → Add program**; or Table Editor → `programs`).
   The import matches program names exactly (case doesn't matter).

## The CSV
Template: [templates/launch-import-template.csv](templates/launch-import-template.csv)

| Column | Required | Notes |
|---|---|---|
| `rm_mobile` | ✅ | The RM's mobile. 10-digit Indian numbers are fine; others need `+country code`. |
| `full_name` | ✅ | |
| `mobile` | ✅ | Seeker's mobile, same rules. Must be unique across all RMs. |
| `email` | | |
| `city` | | |
| `programs` | | Program names separated by `;` |

One file can hold all RMs, or load one RM at a time.

## Steps
1. **Upload:** Table Editor → `import_contacts` → **Insert → Import data from CSV** → choose the file → Import.
2. **Check:** SQL Editor:
   ```sql
   select * from admin_import_check();
   ```
   - **error** rows must be fixed (edit the row in `import_contacts`, or delete it and settle it with the RMs).
   - **warning** rows are informational (duplicates that will be loaded once, numbers already with the same RM).
   Run the check again until there are no errors.
3. **Load:**
   ```sql
   select admin_import_commit();
   ```
   It refuses to run while errors remain. Result example: `{"people_created": 248, "rm_assignments": 248, "program_links": 310}`.
   The staging table is emptied afterwards, and the import is recorded in `audit_log`.

## What the check catches
Missing names · invalid mobiles or emails · RM mobile that isn't an active RM · the same seeker listed under two RMs ·
a seeker already owned by another RM in infiniBliss · unknown program names · duplicate rows for the same RM.

## After the import
- Seekers who later sign in with an imported number are linked automatically and keep their RM.
- Anyone who had already signed up with an imported number is linked during the load.
- Ownership changes afterwards only through Admin transfer (`admin_set_rm`, reason required).
