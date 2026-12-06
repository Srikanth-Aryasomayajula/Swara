const bytes = new TextEncoder();
const hex = data => Array.from(new Uint8Array(data), value => value.toString(16).padStart(2, "0")).join("");
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const digest = async text => hex(await crypto.subtle.digest("SHA-256", bytes.encode(text)));
function text(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}
function profile(input) {
  const name = text(input?.name, 100);
  if (!name) return null;
  const age = input.age;
  const gender = ["Woman", "Man", "Nonbinary", "Prefer not to say"].includes(input.gender) ? input.gender : "";
  const photo = text(input.photo, 128000);
  return {
    name, lastName: text(input.lastName, 100),
    age: Number.isInteger(age) && age >= 1 && age <= 130 ? age : null, gender,
    photo: /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(photo) ? photo : "",
  };
}
async function body(request, max) {
  if (!request.body) throw new RangeError();
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let content = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new RangeError();
    }
    content += decoder.decode(value, { stream: true });
  }
  return JSON.parse(content + decoder.decode());
}
export default {
  async fetch(request, env) {
    const route = new URL(request.url).pathname;
    const origin = request.headers.get("Origin") ?? "";
    // Electron serves the app from a loopback port chosen at launch.
    const allowed = (env.APP_ORIGINS ?? "").split(",").includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
    const headers = { "Cache-Control": "no-store", Vary: "Origin", "X-Content-Type-Options": "nosniff" };
    if (allowed && origin) Object.assign(headers, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" });
    const answer = (value, status = 200) => Response.json(value, { status, headers });
    const error = (message, status) => answer({ error: message }, status);
    if (origin && origin !== new URL(request.url).origin && !allowed) return error("Origin is unavailable.", 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      const config = env.FIREBASE_WEB_CONFIG ? JSON.parse(env.FIREBASE_WEB_CONFIG) : null;
      if (route === "/status") return answer({ enabled: Boolean(config?.apiKey && config?.projectId && config?.authDomain) });
      if (route === "/signin/config.json" && request.method === "GET") return config?.apiKey ? answer(config) : error("Swara sign-in is being configured.", 503);
      if (route.startsWith("/signin/") && request.method === "GET") {
        const page = await env.ASSETS.fetch(request);
        const headers = new Headers(page.headers);
        headers.set("Referrer-Policy", "no-referrer");
        headers.set("Cache-Control", "no-store");
        return new Response(page.body, { status: page.status, headers });
      }
      if (request.method === "POST" && route === "/device/start") {
        if (!config?.apiKey) return error("Swara sign-in is being configured.", 503);
        const ip = request.headers.get("CF-Connecting-IP") ?? "local";
        if (!(await env.AUTH_LIMIT.limit({ key: "start:" + ip })).success) return error("Too many sign-in attempts. Try again in a minute.", 429);
        const { challenge } = await body(request, 1500);
        if (!/^[0-9a-f]{64}$/.test(challenge)) return error("Invalid sign-in request.", 400);
        const ticket = random(24);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM login_attempts WHERE expires <= ?").bind(Date.now()),
          env.DB.prepare("INSERT INTO login_attempts (ticket, challenge, expires) VALUES (?, ?, ?)")
            .bind(await digest(ticket), challenge, Date.now() + 10 * 60000),
        ]);
        return answer({ ticket });
      }
      if (request.method === "POST" && (route === "/signin/complete" || route === "/signin/draft")) {
        if (!config?.apiKey || origin !== new URL(request.url).origin) return error("Sign-in is unavailable.", 403);
        const { ticket, idToken, profile: submitted } = await body(request, 16000);
        if (!/^[0-9a-f]{48}$/.test(ticket) || typeof idToken !== "string") return error("Invalid sign-in request.", 400);
        const key = await digest(ticket);
        const attempt = await env.DB.prepare("SELECT account_id FROM login_attempts WHERE ticket = ? AND expires > ?").bind(key, Date.now()).first();
        if (!attempt || attempt.account_id) return error("Return to Swara and start a fresh sign-in.", 410);
        if (!(await env.AUTH_LIMIT.limit({ key: "verify:" + key })).success) return error("Too many attempts. Try again in a minute.", 429);
        const lookup = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(config.apiKey), {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(10000),
        });
        if (!lookup.ok) return error("Google could not verify this sign-in.", 401);
        const user = (await lookup.json()).users?.[0];
        if (!user?.localId || user.disabled) return error("Sign-in verification failed.", 403);
        // Identity Toolkit verified the token. Read the sign-in provider from that verified token.
        const payload = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), char => char.charCodeAt(0))));
        if (claims.aud !== config.projectId || claims.sub !== user.localId) return error("Sign-in verification failed.", 403);
        const method = claims.firebase?.sign_in_provider === "google.com" ? "google" : claims.firebase?.sign_in_provider === "password" ? "email" : null;
        if (!method || !user.email) return error("This sign-in method is unavailable.", 403);
        if (route === "/signin/draft") {
          const draft = profile(submitted);
          if (user.emailVerified || method !== "email" || !draft?.lastName || draft.age == null) return error("First name, last name, and age are required for new email accounts.", 400);
          await env.DB.prepare("INSERT INTO signup_profiles VALUES (?, ?, ?) ON CONFLICT(firebase_uid) DO UPDATE SET profile = excluded.profile, expires = excluded.expires")
            .bind(user.localId, JSON.stringify(draft), Date.now() + 86400000).run();
          return answer({});
        }
        if (!user.emailVerified) return error("Verify your email address and sign in again.", 403);
        const id = crypto.randomUUID();
        const pieces = text(user.displayName, 200).split(/\s+/);
        const name = pieces.shift() ?? "";
        const draft = await env.DB.prepare("SELECT profile FROM signup_profiles WHERE firebase_uid = ? AND expires > ?").bind(user.localId, Date.now()).first();
        const info = draft ? JSON.parse(draft.profile) : { name, lastName: pieces.join(" "), age: null, gender: "", photo: "" };
        await env.DB.prepare("INSERT OR IGNORE INTO accounts (id, login, salt, password_hash, profile, firebase_uid) VALUES (?, ?, '', '', ?, ?)")
          .bind(id, "firebase:" + user.localId, JSON.stringify(info), user.localId).run();
        const account = await env.DB.prepare("SELECT id FROM accounts WHERE firebase_uid = ?").bind(user.localId).first();
        const [updated] = await env.DB.batch([
          env.DB.prepare("UPDATE login_attempts SET account_id = ? WHERE ticket = ? AND expires > ? AND account_id IS NULL")
            .bind(account.id, key, Date.now()),
          env.DB.prepare("INSERT OR IGNORE INTO login_attempt_identities SELECT ticket, ?, ? FROM login_attempts WHERE ticket = ? AND account_id = ? AND expires > ?")
            .bind(user.email, method, key, account.id, Date.now()),
          env.DB.prepare("DELETE FROM signup_profiles WHERE firebase_uid = ? OR expires <= ?").bind(user.localId, Date.now()),
        ]);
        if (!updated.meta.changes) return error("Return to Swara and start a fresh sign-in.", 410);
        return answer({});
      }
      if (request.method === "POST" && route === "/device/claim") {
        const { ticket, proof } = await body(request, 1500);
        if (!/^[0-9a-f]{48}$/.test(ticket) || !/^[0-9a-f]{64}$/.test(proof)) return error("Invalid sign-in request.", 400);
        const key = await digest(ticket);
        const challenge = await digest(proof);
        const attempt = await env.DB.prepare("SELECT a.account_id, i.email, i.method FROM login_attempts a LEFT JOIN login_attempt_identities i ON i.ticket = a.ticket WHERE a.ticket = ? AND a.challenge = ? AND a.expires > ?")
          .bind(key, challenge, Date.now()).first();
        if (!attempt) return error("This sign-in attempt expired. Start again in Swara.", 410);
        if (!attempt.account_id) return answer({ pending: true });
        const token = random(32);
        const tokenDigest = await digest(token);
        const now = Date.now();
        const [session] = await env.DB.batch([
          env.DB.prepare("INSERT INTO sessions SELECT ?, account_id, ? FROM login_attempts WHERE ticket = ? AND challenge = ? AND expires > ? AND account_id IS NOT NULL")
            .bind(tokenDigest, now + 30 * 86400000, key, challenge, now),
          env.DB.prepare("DELETE FROM login_attempts WHERE ticket = ? AND challenge = ?").bind(key, challenge),
        ]);
        if (!session.meta.changes) return error("This sign-in attempt expired. Start again in Swara.", 410);
        const account = await env.DB.prepare("SELECT id, profile FROM accounts WHERE id = ?").bind(attempt.account_id).first();
        return answer({ token, id: account.id, profile: JSON.parse(account.profile), email: attempt.email, method: attempt.method });
      }
      const token = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      if (!token) return error("Sign in to sync.", 401);
      const sessionDigest = await digest(token);
      const account = await env.DB.prepare("SELECT a.id, a.profile, a.revision FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.digest = ? AND s.expires > ?")
        .bind(sessionDigest, Date.now()).first();
      if (!account) return error("Your session expired. Sign in again.", 401);
      if (route === "/logout" && request.method === "POST") {
        await env.DB.prepare("DELETE FROM sessions WHERE digest = ?").bind(sessionDigest).run();
        return answer({});
      }
      if (route === "/profile" && request.method === "GET") return answer(JSON.parse(account.profile));
      if (route === "/profile" && request.method === "PUT") {
        const info = profile(await body(request, 150000));
        if (!info) return error("First name is required.", 400);
        await env.DB.prepare("UPDATE accounts SET profile = ? WHERE id = ?").bind(JSON.stringify(info), account.id).run();
        return answer(info);
      }
      if (route === "/account" && request.method === "DELETE") {
        await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account.id).run();
        return answer({});
      }
      if (route === "/library" && request.method === "GET") {
        const row = await env.DB.prepare("SELECT library, revision FROM accounts WHERE id = ?").bind(account.id).first();
        return answer({ backup: row.library ? JSON.parse(row.library) : null, revision: row.revision });
      }
      if (route === "/library" && request.method === "PUT") {
        const input = await body(request, 750000);
        const lib = input.backup?.library;
        if (!Number.isSafeInteger(input.revision) || input.backup?.format !== "swara-backup" || input.backup.version !== 1 ||
            !Array.isArray(lib?.playlists) || !Array.isArray(lib?.favorites) || !Array.isArray(lib?.history)) return error("Invalid library data.", 400);
        const update = await env.DB.prepare("UPDATE accounts SET library = ?, revision = revision + 1 WHERE id = ? AND revision = ?")
          .bind(JSON.stringify(input.backup), account.id, input.revision).run();
        if (!update.meta.changes) return error("Another device updated the library. Sync again.", 409);
        return answer({ revision: input.revision + 1 });
      }
      return error("Unknown endpoint.", 404);
    } catch (cause) {
      if (cause instanceof RangeError) return error("This request is too large.", 413);
      if (cause instanceof SyntaxError) return error("Invalid request.", 400);
      return error("Swara accounts are temporarily unavailable.", 503);
    }
  },
};
