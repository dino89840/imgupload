// POST /internal/apk-upload?name=apk/we-movies-1.0.2.apk
// Authorization: Bearer <key> (SHA-256 hash embedded; key held by admin only)
// Raw body streamed to R2, max 100 MB, .apk only.
const KEY_SHA256 = "05dae576267312631c5fd0cf01e7f848a20c917ef6aba3ad6d25ab1402bf18b7";
const MAX_SIZE = 100 * 1024 * 1024;

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    if (!env.MY_BUCKET) return json({ error: "MY_BUCKET binding မရှိပါ" }, 500);
    const auth = request.headers.get("authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    if (!token || hex !== KEY_SHA256) return json({ error: "Unauthorized" }, 401);

    const url = new URL(request.url);
    const name = (url.searchParams.get("name") || "").trim();
    if (!/^apk\/[A-Za-z0-9._-]+\.apk$/.test(name)) {
      return json({ error: "name must be apk/<file>.apk" }, 400);
    }
    const length = Number(request.headers.get("content-length") || 0);
    if (!length) return json({ error: "Content-Length required" }, 411);
    if (length > MAX_SIZE) return json({ error: "File too large (max 100 MB)" }, 413);
    if (!request.body) return json({ error: "No body" }, 400);

    await env.MY_BUCKET.put(name, request.body, {
      httpMetadata: {
        contentType: "application/vnd.android.package-archive",
        cacheControl: "public, max-age=31536000, immutable",
      },
      customMetadata: { source: "apk-upload" },
    });
    const origin = url.origin;
    return json({ ok: true, key: name, size: length, url: `${origin}/files/${name}` });
  } catch (error) {
    console.error("APK upload error:", error);
    return json({ error: error?.message || "R2 upload မအောင်မြင်ပါ" }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// GET /internal/apk-upload — list apk/ objects only (auth required)
export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env.MY_BUCKET) return json({ error: "MY_BUCKET binding မရှိပါ" }, 500);
  if (!(await authorized(request))) return json({ error: "Unauthorized" }, 401);
  const listed = await env.MY_BUCKET.list({ prefix: "apk/" });
  const objects = listed.objects.map(o => ({ key: o.key, size: o.size }));
  return json({ ok: true, objects, total: objects.reduce((a, o) => a + o.size, 0) });
}

// DELETE /internal/apk-upload?name=apk/<file>.apk — apk/ only
export async function onRequestDelete(context) {
  const { request, env } = context;
  if (!env.MY_BUCKET) return json({ error: "MY_BUCKET binding မရှိပါ" }, 500);
  if (!(await authorized(request))) return json({ error: "Unauthorized" }, 401);
  const name = (new URL(request.url).searchParams.get("name") || "").trim();
  if (!/^apk\/[A-Za-z0-9._-]+\.apk$/.test(name)) {
    return json({ error: "name must be apk/<file>.apk" }, 400);
  }
  await env.MY_BUCKET.delete(name);
  return json({ ok: true, deleted: name });
}

async function authorized(request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  return hex === KEY_SHA256;
}
