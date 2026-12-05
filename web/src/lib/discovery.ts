export const SEARCH_LANGUAGES = [
  ["hindi", "Hindi"], ["telugu", "Telugu"], ["tamil", "Tamil"], ["english", "English"],
  ["malayalam", "Malayalam"], ["kannada", "Kannada"], ["punjabi", "Punjabi"],
  ["bengali", "Bengali"], ["marathi", "Marathi"], ["gujarati", "Gujarati"],
  ["urdu", "Urdu"], ["odia", "Odia"], ["assamese", "Assamese"], ["bhojpuri", "Bhojpuri"],
  ["sanskrit", "Sanskrit"], ["german", "German"],
] as const;

export const isSearchLanguage = (value: string) => /^[\p{L}\p{M}][\p{L}\p{M} -]{0,34}$/u.test(value);

export const INDIAN_GENRES = [
  ["Bollywood", "Bollywood film music"], ["Indian indie", "Indian indie music"],
  ["Carnatic", "Carnatic classical music"], ["Hindustani classical", "Hindustani classical music"],
  ["Ghazal", "Indian ghazals"], ["Qawwali", "Qawwali music"], ["Bhajan", "Bhajan devotional music"],
  ["Bhangra", "Punjabi Bhangra"], ["Sufi", "Indian Sufi music"], ["Indian folk", "Indian folk music"],
  ["Indian hip-hop", "Indian hip hop"], ["Rabindra Sangeet", "Rabindra Sangeet"],
  ["Kollywood", "Tamil film songs"], ["Tollywood", "Telugu film songs"], ["Garba", "Gujarati Garba music"],
] as const;
