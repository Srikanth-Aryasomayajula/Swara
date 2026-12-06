import { openAccountBrowser } from "./api";
import { create } from "zustand";
import { createBackup, restoreBackup, type Backup } from "./backup";

export interface Profile { name: string; lastName: string; age: number | null; gender: string; photo: string }
interface Session { id: string; token: string; profile: Profile; email?: string; method?: "google" | "email" }
interface Marker { revision: number; hash: string }
interface Remote { revision: number; backup: Backup | null }

const discovery = "https://srikanth-aryasomayajula.github.io/Swara/swara-service.json";
let endpoint: Promise<string> | undefined;
async function serviceUrl() {
  endpoint ??= (async () => {
    const builtIn = import.meta.env.VITE_SWARA_SYNC_URL as string | undefined;
    const value = builtIn || (await fetch(discovery, { cache: "no-store", signal: AbortSignal.timeout(10000) }).then(res => res.json())).accountService;
    const url = new URL(value);
    if (url.protocol !== "https:" || url.pathname !== "/" || url.username || url.password || url.search || url.hash)
      throw new Error("Swara sign-in is being configured. You can continue as a guest.");
    return url.origin;
  })().catch(() => {
    endpoint = undefined;
    throw new Error("Swara sign-in is being configured. You can continue as a guest.");
  });
  return endpoint;
}
interface SignInAttempt { url: string; ticket: string; proof: string; expires: number }
const attemptKey = "swara:sign-in-attempt";
function savedAttempt() {
  try {
    const data = JSON.parse(sessionStorage.getItem(attemptKey) ?? "null") as SignInAttempt | null;
    return data && data.expires > Date.now() ? data : null;
  } catch { return null; }
}
const sessionKey = "swara:firebase-account-session";
function stored<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; }
  catch { return null; }
}
export const useAccount = create<{ session: Session | null; status: string; needsChoice: boolean; busy: boolean; attempt: SignInAttempt | null; authStatus: string }>(() => ({
  session: stored<Session>(sessionKey), attempt: savedAttempt(), authStatus: "",
  status: "", needsChoice: false, busy: false,
}));
function setSession(session: Session | null) {
  if (session) localStorage.setItem(sessionKey, JSON.stringify(session));
  else localStorage.removeItem(sessionKey);
  useAccount.setState({ session, status: "", needsChoice: false });
}
async function request<T>(path: string, method = "GET", data?: unknown, session = useAccount.getState().session): Promise<T> {
  const response = await fetch((await serviceUrl()) + path, {
    method, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(20000),
    headers: {
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Authorization: "Bearer " + session.token } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && session && session.token === useAccount.getState().session?.token) setSession(null);
    throw new Error(result.error ?? "Could not reach Swara accounts.");
  }
  return result as T;
}
let claiming = false;
function setAttempt(attempt: SignInAttempt | null, authStatus: string) {
  if (attempt) sessionStorage.setItem(attemptKey, JSON.stringify(attempt));
  else sessionStorage.removeItem(attemptKey);
  useAccount.setState({ attempt, authStatus });
}
export function cancelSignIn() { setAttempt(null, "Sign-in cancelled."); }
export async function startSignIn(method: "google" | "email") {
  setAttempt(null, "Getting sign-in ready…");
  const proof = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof));
  const challenge = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const { ticket } = await request<{ ticket: string }>("/device/start", "POST", { challenge }, null);
  const url = new URL("/signin/", await serviceUrl());
  url.hash = new URLSearchParams({ ticket, method }).toString();
  setAttempt({ url: url.href, ticket, proof, expires: Date.now() + 10 * 60000 }, "Finish signing in in your browser, then return to Swara.");
  await openAccountBrowser(url.href);
}
async function claimSignIn() {
  const { attempt } = useAccount.getState();
  if (!attempt || claiming) return;
  if (Date.now() >= attempt.expires) return setAttempt(null, "Sign-in expired. Start again.");
  claiming = true;
  try {
    const value = await request<Session | { pending: boolean }>("/device/claim", "POST", {
      ticket: attempt.ticket, proof: attempt.proof,
    }, null);
    if ("pending" in value || useAccount.getState().attempt?.ticket !== attempt.ticket) return;
    setSession(value);
    setAttempt(null, "");
    useAccount.setState({ authStatus: "Your account is ready." });
    if (value.profile.name) await syncAccount();
  } catch (error) {
    if (useAccount.getState().attempt?.ticket === attempt.ticket) {
      const message = (error as Error).message;
      if (/expired/.test(message)) setAttempt(null, message);
      else useAccount.setState({ authStatus: message });
    }
  } finally { claiming = false; }
}
export async function saveProfile(profile: Profile) {
  const session = useAccount.getState().session;
  if (!session) return;
  const saved = await request<Profile>("/profile", "PUT", profile, session);
  if (useAccount.getState().session?.token === session.token) setSession({ ...session, profile: saved });
}
export async function freshProfile() {
  const session = useAccount.getState().session;
  if (!session) return;
  const profile = await request<Profile>("/profile", "GET", undefined, session);
  if (useAccount.getState().session?.token === session.token) {
    localStorage.setItem(sessionKey, JSON.stringify({ ...session, profile }));
    useAccount.setState({ session: { ...session, profile } });
  }
}
export async function endAccount(deleteData = false) {
  const session = useAccount.getState().session;
  if (!session) return;
  if (deleteData) {
    await request("/account", "DELETE", undefined, session);
    localStorage.removeItem("swara:sync:" + session.id);
  } else {
    await request("/logout", "POST", undefined, session).catch(() => {});
  }
  setSession(null);
}
async function hash(backup: Backup) {
  const input = JSON.stringify([backup.library, backup.settings]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).join(".");
}
export async function syncAccount(choice?: "cloud" | "device" | "merge") {
  const { session, busy } = useAccount.getState();
  if (!session?.profile.name || busy) return;
  const key = "swara:sync:" + session.id;
  const state = useAccount.setState;
  state({ busy: true });
  try {
    const remote = await request<Remote>("/library", "GET", undefined, session);
    if (useAccount.getState().session?.token !== session.token) return;
    const mark = stored<Marker>(key);
    let local = await createBackup();
    let localHash = await hash(local);
    const changed = mark && localHash !== mark.hash;
    if (!choice && (!mark || (changed && remote.revision !== mark.revision))) {
      state({ needsChoice: true, status: mark ? "Both copies changed. Choose how to resolve them." :
        remote.backup ? "Choose how to connect this device to your cloud library." : "Choose Save to Cloud to start syncing this library." });
      return;
    }
    if (choice === "cloud" || choice === "merge" || (!choice && !changed && mark?.revision !== remote.revision)) {
      if (!remote.backup) throw new Error("There is no cloud library yet. Choose Save to Cloud.");
      await restoreBackup(remote.backup, choice === "merge" ? "merge" : "replace", choice !== "merge");
      local = await createBackup();
      localHash = await hash(local);
    }
    if (useAccount.getState().session?.token !== session.token) return;
    const revision = choice === "device" || choice === "merge" || (!choice && changed)
      ? (await request<{ revision: number }>("/library", "PUT", { revision: remote.revision, backup: local }, session)).revision
      : remote.revision;
    localStorage.setItem(key, JSON.stringify({ revision, hash: localHash } satisfies Marker));
    state({ needsChoice: false, status: "Synced" });
  } catch (error) {
    state({ status: (error as Error).message });
  } finally { state({ busy: false }); }
}
export function startAccountSync() {
  const refresh = () => { if (!document.hidden) { void claimSignIn(); void syncAccount(); } };
  refresh();
  window.addEventListener("online", refresh);
  document.addEventListener("visibilitychange", refresh);
  const timer = window.setInterval(refresh, 20000);
  const loginTimer = window.setInterval(() => { if (!document.hidden) void claimSignIn(); }, 2500);
  return () => {
    window.clearInterval(timer);
    window.clearInterval(loginTimer);
    window.removeEventListener("online", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
