/** The only reactions the server accepts. They are drawn as pixel art by the client; no text emoji. */
export const EMOJI_IDS = ['laugh', 'cool', 'angry', 'cry', 'shocked', 'clap'] as const;
export type EmojiId = (typeof EMOJI_IDS)[number];

export const isEmojiId = (v: unknown): v is EmojiId => typeof v === 'string' && (EMOJI_IDS as readonly string[]).includes(v);

/** One reaction per player per this many milliseconds (enforced by the server). */
export const EMOJI_COOLDOWN_MS = 3000;
