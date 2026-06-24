/**
 * 角色辨識色：僅用主綠、slate、色階混合，避免亮藍紫／亮橘／亮青綠名稱
 */
const ghost = 'border-[var(--outline-variant)]';

export const PALETTE = [
  {
    dot: 'bg-[#064e3b]',
    text: 'text-[#064e3b] dark:text-[var(--ds-primary-fg)]',
    bubble: `bg-[color-mix(in_srgb,#064e3b_10%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[color-mix(in_srgb,#064e3b_22%,#1e293b)] dark:text-[#f9fafb]`,
  },
  {
    dot: 'bg-slate-500',
    text: 'text-slate-700 dark:text-slate-300',
    bubble: `bg-[color-mix(in_srgb,#64748b_12%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[color-mix(in_srgb,#64748b_18%,#1e293b)] dark:text-[#f9fafb]`,
  },
  {
    dot: 'bg-[#475569]',
    text: 'text-slate-800 dark:text-slate-300',
    bubble: `bg-[color-mix(in_srgb,#475569_11%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[color-mix(in_srgb,#475569_22%,#1e293b)] dark:text-[#f9fafb]`,
  },
  {
    dot: 'bg-[#334155]',
    text: 'text-slate-800 dark:text-slate-300',
    bubble: `bg-[color-mix(in_srgb,#334155_10%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[color-mix(in_srgb,#334155_24%,#1e293b)] dark:text-[#f9fafb]`,
  },
  {
    dot: 'bg-slate-600',
    text: 'text-slate-800 dark:text-slate-300',
    bubble: `bg-[color-mix(in_srgb,#1e293b_8%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[#1e293b] dark:text-[#f9fafb]`,
  },
  {
    dot: 'bg-[#065f46]',
    text: 'text-[#065f46] dark:text-[var(--ds-primary-fg)]',
    bubble: `bg-[color-mix(in_srgb,#065f46_9%,white)] ${ghost} text-[var(--on-surface)] shadow-ambient dark:bg-[color-mix(in_srgb,#065f46_18%,#1e293b)] dark:text-[#f9fafb]`,
  },
];

/** Returns the color palette entry for a character, stable by array index */
export function getColor(charId, characters) {
  const idx = characters.findIndex(c => c.id === charId);
  return PALETTE[Math.max(0, idx) % PALETTE.length];
}
