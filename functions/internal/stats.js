// GET /internal/stats
// Authorization: Bearer <key> (same key as apk-upload; SHA-256 hash embedded)
// Sums ALL objects in the R2 bucket (paginated list).
const KEY_SHA256 = "05dae576267312631c5fd0cf01e7f848a20c917ef6aba3ad6d25ab1402bf18b7";

export async function onRequestGet(context) {
  const { request, env } = context;
  try {
    if (!env.MY_BUCKET) return json({ error: "MY_BUCKET binding မရှိပါ" }, 500);
    if (!(await authorized(request))) return json({ error: "Unauthorized" }, 401);

    let cursor = undefined;
    let count = 0;
    let total = 0;
    const byPrefix = {};
    do {
      const listed = await env.MY_BUCKET.list({ limit: 1000, cursor });
      for (const o of listed.objects) {
        count += 1;
        total += o.size || 0;
        const top = o.key.includes("/") ? o.key.split("/")[0] + "/" : "(root)";
        if (!byPrefix[top]) byPrefix[top] = { count: 0, bytes: 0 };
        byPrefix[top].count += 1;
        byPrefix[top].bytes += o.size || 0;
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);

    return json({ ok: true, count, total_bytes: total, by_prefix: byPrefix });
  } catch (error) {
    console.error("Stats error:", error);
    return json({ error: error?.message || "Stats မအောင်မြင်ပါ" }, 500);
  }
}

async function authorized(request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  return hex === KEY_SHA256;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
