import { ThumbsDownIcon, ThumbsUpIcon } from "@phosphor-icons/react";
import { IconButton } from "./IconButton";
import { usePlayer } from "../player/player";
import { neutral, useListening, type Rating, type Visual } from "../stores/listening";

export function RatingButtons({ id }: { id: string }) {
  const rating = useListening(s => s.ratings[id]);
  const rate = useListening(s => s.rate);
  return <div className="flex items-center">
    {(["like", "dislike"] as Rating[]).map(value => {
      const Icon = value === "like" ? ThumbsUpIcon : ThumbsDownIcon;
      const label = value === "like" ? "Like" : "Dislike";
      return <button key={value} type="button" aria-label={label} title={label} aria-pressed={rating === value}
        className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-surface-3 aria-pressed:text-accent-text" onClick={() => rate(id, value)}>
        <Icon size={16} weight={rating === value ? "fill" : "regular"} />
      </button>;
    })}
  </div>;
}
export function DislikeButton({ id }: { id: string }) {
  const disliked = useListening(s => s.ratings[id] === "dislike");
  const rate = useListening(s => s.rate);
  return <IconButton label={disliked ? "Remove dislike" : "Dislike"} active={disliked} size="lg" onClick={() => rate(id, "dislike")}>
    <ThumbsDownIcon size={24} weight={disliked ? "fill" : "regular"} />
  </IconButton>;
}

export function PlayerVisual() {
  const visual = useListening(s => s.visual);
  const playing = usePlayer(s => s.status === "playing");
  if (visual === "off") return null;
  return <div aria-hidden="true" className={"swara-visual swara-" + visual} data-playing={playing}>
    {Array.from({ length: visual === "bars" ? 22 : 4 }, (_, index) =>
      <span key={index} style={{ animationDelay: "-" + ((index * 0.173) % 1).toFixed(2) + "s", opacity: 0.4 + (index % 5) * 0.13 }} />)}
  </div>;
}
export function ListeningSettings() {
  const { tone, visual, setTone, setVisual } = useListening();
  return <section className="grid gap-2 rounded-xl bg-surface-2 p-3 text-sm">
    <h3 className="font-semibold">Equalizer and effects</h3>
    <p className="text-fg-2">Equalizer and balance apply to files opened from this device.</p>
    {([["bass", "Bass"], ["mid", "Midrange"], ["treble", "Treble"], ["balance", "Balance"]] as const).map(([key, label]) =>
      <label key={key} className="grid grid-cols-[7rem_1fr] items-center gap-2">
        <span>{label} {key === "balance" ? (tone.balance === 0 ? "Center" : tone.balance < 0 ? "Left" : "Right") : tone[key] + " dB"}</span>
        <input type="range" min={key === "balance" ? -1 : -12} max={key === "balance" ? 1 : 12}
          step={key === "balance" ? 0.1 : 1} value={tone[key]} onChange={event => setTone({ ...tone, [key]: Number(event.target.value) })} />
      </label>)}
    <label className="flex items-center justify-between gap-2">Now Playing animation
      <select value={visual} onChange={event => setVisual(event.target.value as Visual)} className="rounded-lg bg-surface-3 p-2">
        <option value="off">Off</option><option value="bars">Bars</option><option value="waves">Waves</option><option value="rings">Rings</option>
      </select>
    </label>
    <button className="w-fit rounded-full bg-surface-3 px-3 py-2" onClick={() => { setTone(neutral); setVisual("bars"); }}>Reset equalizer and effects</button>
  </section>;
}
