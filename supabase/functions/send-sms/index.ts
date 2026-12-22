// Supabase "Send SMS" auth hook -> MSG91.
// Supabase Auth generates the OTP and calls this function to deliver it.
// Design: docs/identity-and-accounts.md (section "OTP delivery").
//
// Required secrets (Edge Functions -> Secrets):
//   SEND_SMS_HOOK_SECRET  from Authentication -> Hooks (format "v1,whsec_...")
//   MSG91_AUTH_KEY        MSG91 auth key
//   MSG91_TEMPLATE_ID     MSG91 SMS template ID (sender INFTSM, verified by DLT),
//                         from MSG91 -> SMS -> Templates, "Template ID" column
// Optional:
//   MSG91_OTP_VAR         name of the template variable that holds the code,
//                         e.g. "var1" for a template written with ##var1##. Default "var1".
//   ALLOWED_COUNTRY_CODES comma-separated dial codes allowed to receive OTP,
//                         e.g. "91,1,44,971,65,61". Default "91".
//   MSG91_API_BASE        override for local tests only. Default "https://control.msg91.com".
//
// Sends through MSG91's Flow API: the template's variable is filled with the
// Supabase-generated code, so the SMS text always matches the DLT template.

import { Webhook } from "npm:standardwebhooks@1.0.0";

type HookPayload = {
  user: { id: string; phone: string };
  sms: { otp: string };
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const hookError = (status: number, message: string) =>
  json(status, { error: { http_code: status, message } });

function dialCodeOf(phone: string, allowed: string[]): string | null {
  // Longest match first so "971" wins over "9".
  return [...allowed].sort((a, b) => b.length - a.length).find((c) => phone.startsWith(c)) ?? null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return hookError(405, "Method not allowed");

  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  const authKey = Deno.env.get("MSG91_AUTH_KEY");
  const templateId = Deno.env.get("MSG91_TEMPLATE_ID");
  if (!secret || !authKey || !templateId) {
    console.error("send-sms: missing required secrets");
    return hookError(500, "SMS service is not configured");
  }

  // 1. Verify the request really comes from Supabase Auth.
  const raw = await req.text();
  let payload: HookPayload;
  try {
    const wh = new Webhook(secret.replace("v1,whsec_", ""));
    payload = wh.verify(raw, Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return hookError(401, "Invalid signature");
  }

  // Supabase stores phones as digits with country code, no "+".
  const phone = payload.user.phone.replace(/\D/g, "");
  const otp = payload.sms.otp;

  // 2. Country allowlist (SMS-pumping fraud protection).
  const allowed = (Deno.env.get("ALLOWED_COUNTRY_CODES") ?? "91")
    .split(",").map((c) => c.trim()).filter(Boolean);
  if (!dialCodeOf(phone, allowed)) {
    return hookError(400, "Phone login is not available in this country yet. Please use email.");
  }

  // 3. Deliver via MSG91 Flow, filling the template variable with our code.
  const base = Deno.env.get("MSG91_API_BASE") ?? "https://control.msg91.com";
  const otpVar = Deno.env.get("MSG91_OTP_VAR") ?? "var1";

  let res: Response;
  try {
    res = await fetch(`${base}/api/v5/flow`, {
      method: "POST",
      headers: { authkey: authKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        template_id: templateId,
        short_url: "0",
        recipients: [{ mobiles: phone, [otpVar]: otp }],
      }),
    });
  } catch (e) {
    console.error("send-sms: MSG91 unreachable", e);
    return hookError(502, "Could not send the code. Please try again.");
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.type === "error") {
    // Never log the OTP or full phone number.
    console.error("send-sms: MSG91 error", res.status, body?.message, "phone ****" + phone.slice(-4));
    return hookError(502, "Could not send the code. Please try again.");
  }

  return json(200, {});
});
