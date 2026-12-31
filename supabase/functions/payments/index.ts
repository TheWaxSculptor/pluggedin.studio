// Stripe Connect payments for PluggedIn. Deploy with JWT checking off: the webhook has no
// user token, and every other action checks the caller itself.
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. Optional: PLATFORM_FEE_PERCENT (default 10).
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (name: string) => Deno.env.get(name) ?? "";
const SITES = ["https://pluggedin.studio", "https://www.pluggedin.studio", "https://pluggedin-studio.vercel.app"];
const admin = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

class Refusal extends Error { constructor(message: string, readonly status = 400) { super(message); } }

async function stripe(path: string, params?: Record<string, string>, method = params ? "POST" : "GET", key?: string) {
  if (!env("STRIPE_SECRET_KEY")) throw new Refusal("Online payments are not switched on yet.", 503);
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + env("STRIPE_SECRET_KEY"),
      "Content-Type": "application/x-www-form-urlencoded",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: params ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json();
  if (!response.ok) {
    console.error("Stripe", path, response.status, body?.error?.code, body?.error?.message);
    throw new Refusal("Stripe could not complete this. Please try again.", 502);
  }
  return body;
}

function must<T>({ data, error }: { data: T; error: unknown }): T {
  if (error) { console.error("Database", error); throw new Refusal("Something went wrong. Please try again.", 500); }
  return data;
}

async function ownedStudio(db: any, studioId: string, userId: string) {
  const studio = must<any>(await db.from("studios").select("id,name,owner_id,is_sample").eq("id", studioId).maybeSingle());
  if (!studio || studio.owner_id !== userId || studio.is_sample) throw new Refusal("You can only do this for your own studio.", 403);
  return studio;
}

async function refreshAccount(db: any, studioId: string, accountId: string) {
  const account = await stripe("accounts/" + accountId);
  const ready = account.charges_enabled === true && account.payouts_enabled === true;
  must(await db.from("studios").update({ accepts_payments: ready }).eq("id", studioId));
  return { ready, details_submitted: account.details_submitted === true };
}

async function connect(db: any, user: any, body: any, site: string) {
  const studio = await ownedStudio(db, body.studio_id, user.id);
  let row = must<any>(await db.from("studio_payment_accounts").select("stripe_account_id").eq("studio_id", studio.id).maybeSingle());
  if (!row) {
    const account = await stripe("accounts", {
      type: "express", email: user.email, "business_profile[name]": studio.name, "metadata[studio_id]": studio.id,
      "capabilities[card_payments][requested]": "true", "capabilities[transfers][requested]": "true",
    }, "POST", "connect-" + studio.id);
    row = { stripe_account_id: account.id };
    must(await db.from("studio_payment_accounts").upsert({ studio_id: studio.id, ...row }, { onConflict: "studio_id" }));
  }
  const link = await stripe("account_links", {
    account: row.stripe_account_id, type: "account_onboarding",
    refresh_url: site + "/studio-dashboard?payments=retry", return_url: site + "/studio-dashboard?payments=done",
  });
  return { url: link.url };
}

async function status(db: any, user: any, body: any) {
  const studio = await ownedStudio(db, body.studio_id, user.id);
  const row = must<any>(await db.from("studio_payment_accounts").select("stripe_account_id").eq("studio_id", studio.id).maybeSingle());
  return row ? await refreshAccount(db, studio.id, row.stripe_account_id) : { ready: false, details_submitted: false };
}

async function checkout(db: any, user: any, body: any, site: string) {
  const booking = must<any>(await db.from("bookings").select("id,user_id,status,total_cents,booking_date,studio_id").eq("id", body.booking_id).maybeSingle());
  if (!booking || booking.user_id !== user.id) throw new Refusal("Booking not found.", 404);
  if (booking.status !== "confirmed") throw new Refusal("The studio has to confirm this booking before you can pay.");
  if (!(booking.total_cents >= 50)) throw new Refusal("This booking has no price. Please settle payment with the studio.");
  const studio = must<any>(await db.from("studios").select("name,is_sample,accepts_payments").eq("id", booking.studio_id).single());
  const account = must<any>(await db.from("studio_payment_accounts").select("stripe_account_id").eq("studio_id", booking.studio_id).maybeSingle());
  if (!account || studio.is_sample || !studio.accepts_payments) throw new Refusal("This studio does not take online payment yet.");

  const percent = Math.min(50, Math.max(0, Number(env("PLATFORM_FEE_PERCENT") || 10)));
  const fee = Math.round(booking.total_cents * percent / 100);
  must(await db.from("payments").upsert({ booking_id: booking.id, user_id: user.id, amount: booking.total_cents, platform_fee: fee },
    { onConflict: "booking_id", ignoreDuplicates: true }));
  const payment = must<any>(await db.from("payments").select("*").eq("booking_id", booking.id).single());
  if (payment.status !== "pending") throw new Refusal("This booking is already paid.");
  if (payment.checkout_session_id) {
    const old = await stripe("checkout/sessions/" + payment.checkout_session_id);
    if (old.status === "open") return { url: old.url };
    if (old.status === "complete") throw new Refusal("Your payment is being processed. Refresh in a moment.");
  }
  // The key changes only when the last session expired, so a double click cannot open two.
  const session = await stripe("checkout/sessions", {
    mode: "payment", client_reference_id: booking.id, customer_email: user.email,
    "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": payment.currency,
    "line_items[0][price_data][unit_amount]": String(payment.amount),
    "line_items[0][price_data][product_data][name]": `Studio session at ${studio.name}, ${booking.booking_date}`,
    "payment_intent_data[application_fee_amount]": String(payment.platform_fee),
    "payment_intent_data[transfer_data][destination]": account.stripe_account_id,
    "payment_intent_data[metadata][booking_id]": booking.id, "metadata[booking_id]": booking.id,
    success_url: site + "/bookings?paid=1", cancel_url: site + "/bookings",
  }, "POST", `pay-${payment.id}-${payment.checkout_session_id ?? "first"}`);
  must(await db.from("payments").update({ checkout_session_id: session.id }).eq("id", payment.id).eq("status", "pending"));
  return { url: session.url };
}

async function verified(raw: string, header: string) {
  const parts = header.split(",").map((part) => part.split("="));
  const time = parts.find(([name]) => name === "t")?.[1] ?? "";
  if (!env("STRIPE_WEBHOOK_SECRET") || !(Math.abs(Date.now() / 1000 - Number(time)) < 300)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("STRIPE_WEBHOOK_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const [name, hex] of parts) {
    if (name !== "v1" || !/^[0-9a-f]{64}$/.test(hex)) continue;
    const bytes = new Uint8Array(hex.match(/../g)!.map((pair) => parseInt(pair, 16)));
    if (await crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(`${time}.${raw}`))) return true;
  }
  return false;
}

async function webhook(db: any, raw: string) {
  const { type, data: { object } } = JSON.parse(raw);
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && object.payment_status === "paid") {
    const rows = must<any[]>(await db.from("payments")
      .update({ status: "succeeded", paid_at: new Date().toISOString(), payment_intent_id: object.payment_intent, checkout_session_id: object.id })
      .eq("booking_id", object.metadata?.booking_id).eq("amount", object.amount_total).eq("status", "pending").select("id"));
    if (!rows.length) console.warn("Payment event matched no pending payment", object.id);
  } else if (type === "charge.refunded") {
    must(await db.from("payments").update({ status: object.refunded ? "refunded" : "partially_refunded" }).eq("payment_intent_id", object.payment_intent));
  }
  return { received: true };
}

export async function handler(request: Request): Promise<Response> {
  const origin = request.headers.get("origin") ?? "";
  const site = SITES.includes(origin) ? origin : SITES[0];
  const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": site, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", Vary: "Origin" };
  const reply = (body: unknown, code = 200) => new Response(JSON.stringify(body), { status: code, headers });
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return reply({ error: "Not allowed" }, 405);
  try {
    const raw = await request.text(), db = admin(), signature = request.headers.get("stripe-signature");
    if (signature) return await verified(raw, signature) ? reply(await webhook(db, raw)) : reply({ error: "Bad signature" }, 400);
    const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const { data } = await db.auth.getUser(token);
    if (!data?.user) return reply({ error: "Please sign in first." }, 401);
    const body = JSON.parse(raw || "{}");
    if (![body.studio_id, body.booking_id].some((id) => /^[0-9a-f-]{36}$/i.test(id ?? ""))) return reply({ error: "Bad request" }, 400);
    if (body.action === "connect") return reply(await connect(db, data.user, body, site));
    if (body.action === "status") return reply(await status(db, data.user, body));
    if (body.action === "checkout") return reply(await checkout(db, data.user, body, site));
    return reply({ error: "Unknown action" }, 400);
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status);
    console.error(error);
    return reply({ error: "Something went wrong. Please try again." }, 500);
  }
}
if (import.meta.main) Deno.serve(handler);
