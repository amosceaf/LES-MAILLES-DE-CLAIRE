const DATA_API_URL = "https://ep-mute-rain-bgey2qw6.apirest.c-9.eu-central-1.aws.neon.tech/lmc/rest/v1";
const enc = new TextEncoder();

function hex(buffer) {
  return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", value));
}
async function hmac(key, value) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(value)));
}
async function signingKey(secret, date, region) {
  const kDate = await hmac(enc.encode("AWS4" + secret), date);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  try {
    const authorization = request.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Connexion administrateur requise." }, 401);

    // The Data API validates the JWT and RLS confirms that this user is the LMC administrator.
    const check = await fetch(DATA_API_URL + "/lmc_admins?select=user_id&limit=1", {
      headers: { Authorization: authorization, Accept: "application/json" }
    });
    if (!check.ok) return json({ error: "Accès administrateur refusé." }, 403);
    const adminRows = await check.json();
    if (!Array.isArray(adminRows) || adminRows.length !== 1) return json({ error: "Accès administrateur refusé." }, 403);

    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function") return json({ error: "Aucune image reçue." }, 400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return json({ error: "Format accepté : JPG, PNG ou WEBP." }, 400);
    if (file.size < 1 || file.size > 6 * 1024 * 1024) return json({ error: "Chaque image doit peser 6 Mo maximum." }, 400);

    const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
    const key = "products/" + crypto.randomUUID() + "." + ext;
    const body = await file.arrayBuffer();
    const payloadHash = hex(await digest(body));
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const region = env.LMC_STORAGE_REGION;
    const scope = dateStamp + "/" + region + "/s3/aws4_request";
    const endpoint = new URL(env.LMC_STORAGE_ENDPOINT);
    const url = new URL(endpoint.origin + "/" + env.LMC_STORAGE_BUCKET + "/" + key.split("/").map(encodeURIComponent).join("/"));
    const contentType = file.type;
    const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date";
    const canonicalHeaders = "content-type:" + contentType + "\nhost:" + url.host + "\nx-amz-content-sha256:" + payloadHash + "\nx-amz-date:" + amzDate;
    const canonicalRequest = "PUT\n" + url.pathname + "\n\n" + canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash;
    const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex(await digest(enc.encode(canonicalRequest)));
    const keyBytes = await signingKey(env.LMC_STORAGE_SECRET_ACCESS_KEY, dateStamp, region);
    const signature = hex(await hmac(keyBytes, stringToSign));
    const auth = "AWS4-HMAC-SHA256 Credential=" + env.LMC_STORAGE_ACCESS_KEY_ID + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;

    const upload = await fetch(url.toString(), {
      method: "PUT",
      headers: {
        Authorization: auth,
        "Content-Type": contentType,
        "x-amz-date": amzDate,
        "x-amz-content-sha256": payloadHash
      },
      body
    });
    if (!upload.ok) {
      const detail = await upload.text().catch(() => "");
      console.error("LMC storage upload failed", upload.status, detail.slice(0, 400));
      return json({ error: "Le stockage de la photo a échoué. Réessayez." }, 502);
    }
    return json({ url: url.toString(), key });
  } catch (error) {
    console.error("LMC photo upload", error);
    return json({ error: "Impossible de traiter cette image pour le moment." }, 500);
  }
}
