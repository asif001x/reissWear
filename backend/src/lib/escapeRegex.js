/** Escapes `text` for a literal match inside a RegExp (used for "contains" searches). */
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
