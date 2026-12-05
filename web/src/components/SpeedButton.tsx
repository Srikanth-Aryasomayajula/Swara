import { useState } from "react";
import { PLAYBACK_SPEEDS, usePlayer } from "../player/player";
import { cn } from "../lib/format";
import { Modal } from "./Modal";

export function SpeedButton() {
  const speed = usePlayer(s => s.speed);
  const setSpeed = usePlayer(s => s.setSpeed);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label={`Playback speed, ${speed}x`} title="Playback speed"
      aria-haspopup="dialog" aria-expanded={open}
      className="shrink-0 rounded-full px-2 py-2 text-sm font-semibold tabular-nums text-fg-2 hover:bg-surface-3 hover:text-fg"
      onClick={() => setOpen(true)}>{speed}x</button>
    <Modal open={open} title="Playback speed" onClose={() => setOpen(false)}>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Playback speed options">
        {PLAYBACK_SPEEDS.map(value =>
          <button type="button" key={value} aria-pressed={value === speed}
            className={cn("min-h-11 rounded-xl px-2 py-2 text-sm font-medium", value === speed ? "bg-accent text-accent-ink" : "bg-surface-3 hover:bg-surface-4")}
            onClick={() => { setSpeed(value); setOpen(false); }}>
            {value}x{value === 1 && <span className="block text-xs opacity-70">Default</span>}
          </button>
        )}
      </div>
    </Modal>
  </>;
}
