# Launch Checklist

Items that must be done before infiniBliss goes live. Tick them off as they are completed.
Store and setup details are in [ios-setup-checklist.md](ios-setup-checklist.md).

## SMS / OTP
- [ ] Register your own **infiniBliss** OTP template on Vilpower (DLT, sender INFTSM).
      When it's approved, add it in MSG91 and change only the `MSG91_TEMPLATE_ID` secret
      in Supabase (Edge Functions → Secrets). No code change needed.
      _Until then the app uses `infinitheism_portal_login_v1` (MSG91 template `68760e83d6fc0555bd308332`)._
- [ ] Before launch, remove the test number **9876543210** (Supabase → Authentication → Phone →
      Test Phone Numbers and OTPs).
- [ ] Also remove the test numbers **919876500001–003** (Meera, Arjun, Kavya; see [test-users.md](test-users.md))
      and delete those users (reset SQL in that doc).

## Apple
- [ ] Start **Apple Developer Program / D‑U‑N‑S** enrollment soon (as an Organization) — it takes 1–2 weeks.
