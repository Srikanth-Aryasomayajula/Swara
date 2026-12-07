import { create } from "zustand";
import { openPlaylistBrowser } from "./api";
import { toast } from "../stores/ui";

const website = "https://srikanth-aryasomayajula.github.io/Swara";
const interval = 6 * 60 * 60 * 1000;
const parts = (version: string) => version.split(".").map(Number);
let checkedAt = 0;
let notified = "";
let pending: Promise<string | null> | null = null;

export const useAppUpdates = create<{
  status: "idle" | "checking" | "current" | "available" | "error";
  version: string | null;
}>(() => ({ status: "idle", version: null }));

export function isNewerVersion(candidate: string, installed: string): boolean {
  const current = parts(installed);
  const next = parts(candidate);
  const difference = next.map((value, index) => value - current[index]).find(value => value !== 0);
  return (difference ?? 0) > 0;
}

export function openSwaraDownloads() {
  void openPlaylistBrowser(website + "/download.html").catch(() => {
    toast("Couldn’t open the Swara downloads page.", "error");
  });
}

export function checkAppUpdate(reportFailure = true): Promise<string | null> {
  if (pending) return pending;
  checkedAt = Date.now();
  useAppUpdates.setState({ status: "checking" });
  pending = (async () => {
    const response = await fetch(website + "/version.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error("Swara website unavailable");
    const { version } = await response.json() as { version?: unknown };
    if (typeof version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) {
      throw new Error("Invalid Swara version");
    }
    const available = isNewerVersion(version, __APP_VERSION__) ? version : null;
    useAppUpdates.setState({ version: available, status: available ? "available" : "current" });
    return available;
  })().catch(() => {
    useAppUpdates.setState(state => ({
      status: reportFailure ? "error" : state.version ? "available" : "idle",
    }));
    return null;
  }).finally(() => { pending = null; });
  return pending;
}

export function monitorAppUpdates() {
  let active = true;
  const check = () => {
    if (document.visibilityState !== "visible" || Date.now() - checkedAt < interval) return;
    void checkAppUpdate(false).then(version => {
      if (!active || !version || version === notified) return;
      notified = version;
      toast(`Swara ${version} is available.`, "info", { label: "Get update", run: openSwaraDownloads });
    });
  };
  const first = window.setTimeout(check, 3_000);
  const timer = window.setInterval(check, interval);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    active = false;
    window.clearTimeout(first);
    window.clearInterval(timer);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}
