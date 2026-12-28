// Deploy: supabase functions deploy login-username --no-verify-jwt
// Resolves username -> email server-side (email never returned), signs in,
// returns session tokens only. Generic error prevents account enumeration.
import { createClient } from "jsr:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type,authorization,apikey" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { identifier, password } = await req.json().catch(() => ({}));
  const fail = () => json({ error: "Email/username or password is incorrect." }, 401);
  if (!identifier || !password) return fail();
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let email = String(identifier).trim();
  if (!email.includes("@")) {
    const uname = email.toLowerCase().replace(/^@/, "");
    const { data: profile } = await admin.from("profiles").select("id,disabled").eq("username", uname).maybeSingle();
    if (!profile || profile.disabled) return fail();
    const { data } = await admin.auth.admin.getUserById(profile.id);
    if (!data.user?.email) return fail();
    email = data.user.email;
  }
  const client = createClient(url, anon);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) return fail();
  // Disabled members and public sign-ups with no profile get no session,
  // whichever identifier they used.
  const { data: prof } = await admin.from("profiles").select("disabled").eq("id", data.user.id).maybeSingle();
  if (!prof || prof.disabled) { await admin.auth.admin.signOut(data.user.id).catch(() => {}); return fail(); }
  return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
});
