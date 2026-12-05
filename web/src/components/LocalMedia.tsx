import { useEffect, useRef, useState } from "react";
import { usePlayer } from "../player/player";
import { neutral, useListening } from "../stores/listening";
import { Modal } from "./Modal";

function makeGraph(media: HTMLMediaElement) {
  const context = new AudioContext();
  const source = context.createMediaElementSource(media);
  const bass = new BiquadFilterNode(context, { type: "lowshelf", frequency: 120 });
  const mid = new BiquadFilterNode(context, { type: "peaking", frequency: 1000, Q: 0.75 });
  const treble = new BiquadFilterNode(context, { type: "highshelf", frequency: 6500 });
  const balance = context.createStereoPanner();
  source.connect(bass).connect(mid).connect(treble).connect(balance).connect(context.destination);
  return { context, bass, mid, treble, balance };
}
export function LocalMedia({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [video, setVideo] = useState(true);
  const [error, setError] = useState("");
  const [effects, setEffects] = useState(false);
  const media = useRef<HTMLVideoElement>(null);
  const graph = useRef<ReturnType<typeof makeGraph> | null>(null);
  const tone = useListening(s => s.tone);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!effects || !graph.current) return;
    const g = graph.current;
    g.bass.gain.value = tone.bass;
    g.mid.gain.value = tone.mid;
    g.treble.gain.value = tone.treble;
    g.balance.pan.value = tone.balance;
  }, [effects, tone]);
  useEffect(() => () => { void graph.current?.context.close().catch(() => {}); }, []);
  const videoFile = !!file && (file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(file.name));
  return <Modal open onClose={onClose} title="Open local media">
    <div className="grid gap-3">
      <label className="text-sm">Choose an audio or video file
        <input type="file" className="mt-2 block w-full" accept="audio/*,video/*,.flac,.opus,.m4a,.mkv,.mov" onChange={event => {
          const picked = event.target.files?.[0];
          if (picked) {
            setError("");
            setFile(picked);
            setVideo(true);
          }
        }} />
      </label>
      {file && <p className="truncate font-medium">{file.name}</p>}
      {videoFile && <div className="flex gap-2" aria-label="Local playback mode">
        <button className="rounded-full bg-surface-3 px-3 py-2" type="button" aria-pressed={!video} onClick={() => setVideo(false)}>Audio</button>
        <button className="rounded-full bg-surface-3 px-3 py-2" type="button" aria-pressed={video} onClick={() => setVideo(true)}>Video</button>
      </div>}
      <video ref={media} src={source || undefined} controls playsInline
        className={!source ? "hidden" : videoFile && video ? "max-h-[42dvh] w-full rounded-xl bg-black" : "h-12 w-full"}
        onPlay={() => { const player = usePlayer.getState(); if (player.status === "playing" || player.status === "loading") player.toggle(); }}
        onError={() => { if (source) setError("This device could not play that file. Try MP3 for audio or MP4 with H.264 and AAC for video."); }} />
      {file && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={effects} className="rounded-full bg-surface-3 px-3 py-2 text-sm disabled:opacity-50" onClick={() => {
          if (!media.current) return;
          try {
            graph.current ??= makeGraph(media.current);
            void graph.current.context.resume().catch(() => setError("Could not start the equalizer."));
            setEffects(true);
          } catch { setError("Equalizer playback is unavailable on this device."); }
        }}>{effects ? "Equalizer on" : "Apply saved equalizer"}</button>
        {effects && <button type="button" className="rounded-full bg-surface-3 px-3 py-2 text-sm" onClick={() => useListening.getState().setTone(neutral)}>Reset equalizer</button>}
      </div>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
    </div>
  </Modal>;
}
