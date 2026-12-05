import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Rating = "like" | "dislike";
export type Visual = "off" | "bars" | "waves" | "rings";
export const neutral = { bass: 0, mid: 0, treble: 0, balance: 0 };
type Tone = typeof neutral;
export const useListening = create(persist<{
  tone: Tone; visual: Visual; ratings: Record<string, Rating>;
  setTone: (tone: Tone) => void; setVisual: (visual: Visual) => void;
  rate: (id: string, rating: Rating) => void;
}>((set) => ({
  tone: neutral, visual: "bars", ratings: {},
  setTone: tone => set({ tone }),
  setVisual: visual => set({ visual }),
  rate: (id, rating) => set(({ ratings }) => {
    const next = { ...ratings };
    if (next[id] === rating) delete next[id];
    else next[id] = rating;
    return { ratings: next };
  }),
}), { name: "swara:listening" }));
