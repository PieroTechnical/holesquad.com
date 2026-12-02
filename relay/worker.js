// Cloudflare Worker: takes playtest sign-ups from holesquad.com and posts them
// to a private Discord channel. The webhook URL lives in the DISCORD_WEBHOOK
// secret, never in the page.

const ALLOWED_ORIGINS = ["https://holesquad.com", "https://www.holesquad.com", "http://localhost:8787"];
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[A-Za-z]{2,}$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return new Response("Not found", { status: 404, headers: cors });
    if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, "bad origin", cors);

    let body;
    try {
      body = await request.json();
    } catch {
      return reply(400, "bad request", cors);
    }

    // Honeypot: bots fill the hidden field. Pretend it worked.
    if (body.website) return reply(200, "ok", cors);

    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) return reply(400, "bad email", cors);

    // One sign-up per IP per minute.
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.SIGNUPS) {
      const key = "ip:" + ip;
      if (await env.SIGNUPS.get(key)) return reply(429, "slow down", cors);
      await env.SIGNUPS.put(key, "1", { expirationTtl: 60 });
      if (await env.SIGNUPS.get("email:" + email)) return reply(200, "ok", cors);
      await env.SIGNUPS.put("email:" + email, new Date().toISOString());
    }

    const country = request.cf && request.cf.country ? request.cf.country : "??";
    const res = await fetch(env.DISCORD_WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "holesquad.com",
        content: "`" + email + "` · " + country,
        allowed_mentions: { parse: [] },
      }),
    });

    return res.ok ? reply(200, "ok", cors) : reply(502, "relay failed", cors);
  },
};

function reply(status, message, headers) {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
