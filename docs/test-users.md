# Test users (three roles, three devices)

| Role | Name in app | Mobile | Fixed code |
|---|---|---|---|
| Seeker | Meera (Test Seeker) | 98765 00001 | 111111 |
| RM | Arjun (Test RM) | 98765 00002 | 222222 |
| Admin | Kavya (Test Admin) | 98765 00003 | 333333 |

No SMS is sent to test numbers; the fixed code always works. **Remove them before launch** (see launch-checklist.md).

## 1. Add the test numbers (Supabase dashboard)
Authentication → Sign In / Providers → **Phone** → *Test Phone Numbers and OTPs*. Keep any existing entry and add:
```
919876500001=111111,919876500002=222222,919876500003=333333
```
Set *Test OTPs valid until* to a date a few weeks ahead → **Save**.

## 2. Phase 1 SQL
If not done yet: SQL Editor → run `supabase/migrations/20261226000000_people_rm.sql` once.

## 3. Sign in: RM and Admin devices first
On device 2 sign in with 98765 00002 / 222222, and on device 3 with 98765 00003 / 333333.
They will see the welcome screen ("Let's get you connected"). **Don't fill it in**; leave it open.

## 4. Give them their roles and names (SQL Editor)
```sql
update public.accounts a set role = v.role::public.app_role
from (values ('919876500002', 'rm'), ('919876500003', 'admin')) v(phone, role)
join auth.users u on u.phone = v.phone
where a.id = u.id;

update public.profiles p set display_name = v.name, updated_at = now()
from (values ('919876500001', 'Meera (Test Seeker)'),
             ('919876500002', 'Arjun (Test RM)'),
             ('919876500003', 'Kavya (Test Admin)')) v(phone, name)
join auth.users u on u.phone = v.phone
where p.account_id = u.id;

-- check
select u.phone, a.role, p.display_name
from auth.users u join public.accounts a on a.id = u.id join public.profiles p on p.account_id = u.id
where u.phone like '9198765000%' order by u.phone;
```
Then fully close and reopen the app on devices 2 and 3: Arjun lands on Home with **My contacts**, Kavya with **Admin**.

## 5. Seeker device last
Device 1: sign in with 98765 00001 / 111111 → enter "Meera (Test Seeker)" → choose **Arjun (Test RM)** → Home shows "Your Relationship Manager: Arjun".

## Reset (start over)
```sql
-- removes the three test users and everything linked to them
delete from public.people where mobile like '9198765000%';
select public.tombstone_account(id) from auth.users where phone like '9198765000%';
delete from auth.users where phone like '9198765000%';
```
