import { create } from "zustand";
import { streamSource } from "../lib/api";
import type { Track } from "../lib/types";
import { usePlayer } from "./player";
import { toast } from "../stores/ui";

export const usePreview = create<{ id: string | null; loading: boolean }>(() => ({ id: null, loading: false }));
let audio: HTMLAudioElement | null = null;
let request = 0;

export function stopPreview() {
  request++;
  audio?.pause();
  audio?.removeAttribute("src");
  audio?.load();
  audio = null;
  usePreview.setState({ id: null, loading: false });
}

usePlayer.subscribe((now, before) => {
  if (usePreview.getState().id && (now.status === "loading" || now.status === "playing") &&
      (now.status !== before.status || now.queue !== before.queue || now.index !== before.index)) stopPreview();
});

export async function playPreview(track: Track) {
  const previous = usePreview.getState().id;
  stopPreview();
  if (previous === track.id) return;
  const player = usePlayer.getState();
  if (player.status === "playing" || player.status === "loading") player.toggle();
  const token = request;
  const clip = new Audio();
  audio = clip;
  clip.muted = player.muted;
  clip.volume = player.volume;
  const fail = () => {
    if (token !== request) return;
    stopPreview();
    toast("The preview could not be played.", "error");
  };
  clip.onplaying = () => { if (token === request) usePreview.setState({ loading: false }); };
  clip.ontimeupdate = () => { if (token === request && clip.currentTime >= 30) stopPreview(); };
  clip.onended = () => { if (token === request) stopPreview(); };
  clip.onerror = fail;
  usePreview.setState({ id: track.id, loading: true });
  try {
    const source = track.audioUrl ?? streamSource(track.id, "audio", "sd");
    const url = typeof source === "string" ? source : await source;
    if (token !== request) return;
    clip.src = url;
    await clip.play();
  } catch {
    fail();
  }
}
