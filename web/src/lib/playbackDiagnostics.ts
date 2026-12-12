import { Capacitor } from "@capacitor/core";
import { create } from "zustand";

export const hasPlaybackDiagnostics = Capacitor.getPlatform() === "ios";
export const usePlaybackDiagnostics = create<{ lines: string[] }>(() => ({ lines: [] }));

export function recordPlaybackDiagnostic(message: string) {
  if (!hasPlaybackDiagnostics) return;
  const safe = message.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]+/gi, "[URL omitted]").replace(/[\r\n]/g, " ").slice(0, 300);
  const time = new Date().toISOString();
  usePlaybackDiagnostics.setState(({ lines }) => ({ lines: [...lines.slice(-39), `${time} ${safe}`] }));
}
