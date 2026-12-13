// Xác thực:
//  - Thiết bị (Pi): header "Authorization: Bearer <DEVICE_TOKEN>".
//  - Người quản trị: Cloudflare Access đứng trước Worker và gắn JWT vào header
//    "Cf-Access-Jwt-Assertion". Worker tự kiểm chữ ký + aud + hạn của JWT, nên
//    dù ai đó gọi thẳng Worker (bỏ qua Access) cũng không vào được.

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  DEVICE_TOKEN?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Chỉ đặt trong .dev.vars khi chạy `wrangler dev` trên máy. */
  DEV_SKIP_ACCESS?: string;
}

const enc = new TextEncoder();

export async function deviceAuthorized(req: Request, env: Env): Promise<boolean> {
  const token = env.DEVICE_TOKEN;
  // Chưa đặt, hoặc đặt khoá quá ngắn (dễ đoán) thì từ chối hết
  if (!token || token.length < 16) return false;
  const header = req.headers.get("Authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = enc.encode(given);
  const b = enc.encode(token);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------- Cloudflare Access

interface Jwk extends JsonWebKey { kid: string }
let cachedKeys: { at: number; keys: Jwk[] } | null = null;

async function accessKeys(team: string): Promise<Jwk[]> {
  if (cachedKeys && Date.now() - cachedKeys.at < 3600_000) return cachedKeys.keys;
  const res = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Không lấy được khoá Access: ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  cachedKeys = { at: Date.now(), keys: body.keys };
  return body.keys;
}

function b64urlDecode(s: string): Uint8Array {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface AdminUser { email: string }

/** Trả về người dùng nếu JWT Access hợp lệ, ngược lại null. */
export async function adminUser(req: Request, env: Env): Promise<AdminUser | null> {
  if (env.DEV_SKIP_ACCESS === "1") {
    const host = new URL(req.url).hostname;
    // Chỉ cho bỏ qua khi chạy trên máy mình
    if (host === "localhost" || host === "127.0.0.1") return { email: "dev@localhost" };
  }

  const team = (env.ACCESS_TEAM_DOMAIN ?? "").replace(/\/+$/, "");
  const aud = env.ACCESS_AUD ?? "";
  if (!team || !aud) return null; // chưa cấu hình Access: đóng cửa

  const jwt = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return null;
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0]))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1]))) as {
      aud?: string | string[]; exp?: number; nbf?: number; iss?: string; email?: string;
    };
    if (header.alg !== "RS256") return null;

    const keys = await accessKeys(team);
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
    );
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return null;

    const now = Math.floor(Date.now() / 1000);
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(aud)) return null;
    if (payload.exp !== undefined && payload.exp < now) return null;
    if (payload.nbf !== undefined && payload.nbf > now + 60) return null;
    if (payload.iss && payload.iss.replace(/\/+$/, "") !== team) return null;

    return { email: payload.email ?? "" };
  } catch {
    return null;
  }
}
