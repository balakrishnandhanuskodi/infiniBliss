# Circles and chat (v1)

Migration: `supabase/migrations/20261222000000_circles_chat.sql` · tests: `supabase/tests/circles_test.sql`

## Rules
| Topic | Rule |
|---|---|
| Who creates circles | Staff only: RM, Moderator, Admin. Creator becomes the circle's **host**. |
| Circle types | **Circle** (community) and **RM Connect** (created by RMs or Admins). |
| Joining | 8-character **join code** (no 0/O/1/I), shared by the host; or a host/Moderator/Admin adds someone by **Account Number**. |
| Reading & posting | Only members. Moderators and Admins can *read* every circle for safety, but post only where they are members. |
| Removing a message | Sender, the circle's host, Moderators and Admins. Shows "Message removed"; the text is erased. Removals by others are audited. |
| Leaving | Anyone can leave; hosts/Moderators/Admins can remove members (audited). |
| Deleted account | Memberships removed; past messages stay and show **"Former member"**. |
| Unread counts | Kept on the server (`mark_circle_read`), so they're correct across phone and web. |
| Live updates | Supabase Realtime on `messages` and `circle_members`, filtered by the same security rules. |

## Not in v1 (planned)
Photos/voice/files, reactions and replies, editing messages, push notifications ("Bliss Notifications"),
one-to-one chat, circle photo, archiving circles from the app, search.

## Joining: ideas under review (waiting on current-workflow input)
Today: join code, or a host adds by Account Number. Options discussed:
1. **Automatic circles:** RM Connect created on RM assignment; program/batch circles from registrations; rule-based "smart" circles (city, program completed).
2. **Gathering mode:** one-tap join for people at an in-person satsang (nearby detection or a short rotating "satsang word"); can record attendance.
3. **Discover and request:** browse open circles; host approves requests.
4. **Vouch for a friend:** a member invites a contact as a guest until the host accepts.
5. **Joining with intention:** show circle guidelines and confirm before entering.
6. **WhatsApp-style:** add by mobile number (incl. people not yet signed up), invite link, QR code. Links and QR need a web domain and the store build.

Inputs needed: where program registrations live today, how RMs are assigned to seekers,
how circles/batches/groups are formed and run today (WhatsApp groups?), and who manages them.
