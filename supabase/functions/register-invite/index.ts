// Deploy: supabase functions deploy register-invite --no-verify-jwt
// Secrets SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are auto-provided by Supabase.
import { createClient } from "jsr:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type,authorization,apikey" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
async function sha256(s: string) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, "0")).join(""); }
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { email, password, username, displayName, inviteCode } = await req.json().catch(() => ({}));
  const uname = String(username || "").toLowerCase().replace(/^@/, "");
  if (!email || !password || password.length < 8 || !/^[a-z0-9_.]{3,20}$/.test(uname) || !inviteCode)
    return json({ error: "Check email, password (8+ chars), username and invite code." }, 400);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: taken } = await admin.from("profiles").select("id").eq("username", uname).maybeSingle();
  if (taken) return json({ error: "That username is taken." }, 409);
  const hash = await sha256(String(inviteCode).trim().toUpperCase());
  const { data: invite } = await admin.from("invites").select("*").eq("code_hash", hash).maybeSingle();
  if (!invite || invite.revoked || invite.uses >= invite.max_uses || (invite.expires_at && new Date(invite.expires_at) < new Date()))
    return json({ error: "Invite code is invalid, expired or used up." }, 403);
  const { data: user, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !user.user) return json({ error: error?.message || "Could not create account." }, 400);
  const { error: pErr } = await admin.from("profiles").insert({ id: user.user.id, username: uname, display_name: displayName || uname });
  if (pErr) { await admin.auth.admin.deleteUser(user.user.id); return json({ error: pErr.message }, 400); }
  await admin.from("invites").update({ uses: invite.uses + 1 }).eq("id", invite.id);
  return json({ ok: true });
});
