import { create } from "zustand";
import { en } from "./en";

export type { Language, Messages } from "./en";
export type Lang = string;
export const useI18n = create(() => ({ lang: "en", t: en }));
export const useT = () => en;
export const getT = () => en;
export const getLang = () => "en";
