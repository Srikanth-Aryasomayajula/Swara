import { Capacitor } from "@capacitor/core";

/**
 * Resolving tracks on iOS goes through the app's own network stack (ios/App/App/MusikeYouTube.swift): YouTube
 * bot-checks the web view's requests, and only the native one gets a URL the phone can read to the end.
 */
interface ResolveResult {
  url: string;
  mime: string;
  title: string;
  duration: number;
  error?: string;
  code?: string;
  diagnostics?: string[];
}

interface MessageBridge {
  postMessage(message: unknown): void;
}

const bridge = (
  globalThis as { webkit?: { messageHandlers?: { musikeResolve?: MessageBridge } } }
).webkit?.messageHandlers?.musikeResolve;

export const nativeResolverAvailable = () => !!bridge && Capacitor.getPlatform() === "ios";

const pending = new Map<number, (result: ResolveResult) => void>();
let sequence = 0;

(globalThis as { __musikeResolve?: (req: number, result: ResolveResult) => void }).__musikeResolve = (req, result) => {
  const done = pending.get(req);
  if (!done) return;
  pending.delete(req);
  done(result);
};

/** Asks the iOS side for a stream URL; rejects with the reason YouTube gave. */
export function resolveNatively(videoId: string, lang: string, region: string, failedUrl?: string): Promise<ResolveResult> {
  return new Promise((resolve, reject) => {
    if (!bridge) {
      reject(new Error("musikeResolve bridge is missing"));
      return;
    }
    const req = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(req);
      reject(new Error("YouTube took too long to answer."));
    }, 120_000);
    pending.set(req, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    bridge.postMessage({ req, id: videoId, lang, region, ...(failedUrl ? { failedUrl } : {}) });
  });
}
