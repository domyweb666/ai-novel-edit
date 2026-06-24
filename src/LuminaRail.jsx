import React from 'react';
import {
  BookOpen, Users, Clapperboard, Settings, HelpCircle, Sparkles,
} from 'lucide-react';

/**
/**
 * Lumina Scribe 式窄軌導航（設計系統：Secondary 底、Primary 強調）
 */
// eslint-disable-next-line no-unused-vars
const Item = ({ active, id, icon: Icon, label, onClick }) => {
  const isOn = active === id;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center gap-1 transition-all ${
        isOn
          ? 'scale-110 font-bold text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]'
          : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] dark:text-[var(--ds-text-muted)] dark:hover:text-[var(--ds-text)]'
      }`}
    >
      <Icon size={22} strokeWidth={isOn ? 2.25 : 1.75} />
      <span className="font-ui text-sm uppercase tracking-tighter max-w-[4.5rem] text-center leading-tight">
        {label}
      </span>
    </button>
  );
};

export default function LuminaRail({
  active = 'structure',
  onStructure,
  onCharacters,
  onScenes,
  onSettings,
  onHelp,
}) {
  return (
    <aside className="hb-sidebar fixed left-0 top-0 z-40 flex h-full w-20 flex-col items-center py-8 dark:bg-[var(--ds-secondary)]">
      <div className="mb-10">
        <span className="font-ui text-lg font-semibold text-[var(--primary-to)] dark:text-[var(--ds-primary-fg)]">SM</span>
      </div>
      <nav className="flex flex-1 flex-col gap-8">
        <Item active={active} id="structure" icon={BookOpen} label="結構" onClick={onStructure} />
        <Item active={active} id="characters" icon={Users} label="角色" onClick={onCharacters} />
        <Item active={active} id="scenes" icon={Clapperboard} label="場景" onClick={onScenes} />
      </nav>
      <div className="mt-auto flex flex-col gap-6">
        <button
          type="button"
          onClick={onSettings}
          className="text-[var(--on-surface-variant)] transition-colors hover:text-[var(--on-surface)] dark:text-[var(--ds-text-muted)] dark:hover:text-[var(--ds-text)]"
          title="設定與更多"
        >
          <Settings size={22} />
        </button>
        <button
          type="button"
          onClick={onHelp}
          className="text-[var(--on-surface-variant)] transition-colors hover:text-[var(--on-surface)] dark:text-[var(--ds-text-muted)] dark:hover:text-[var(--ds-text)]"
          title="說明"
        >
          <HelpCircle size={22} />
        </button>
        <div
          className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--primary-to)_28%,transparent)] bg-[var(--surface-container-lowest)] text-sm font-semibold text-[var(--primary-to)] dark:border-[color-mix(in_srgb,var(--ds-primary)_50%,transparent)] dark:bg-[color-mix(in_srgb,var(--ds-primary)_35%,var(--ds-secondary))] dark:text-[var(--ds-primary-fg)]"
          title="創作模式"
        >
          <Sparkles size={16} />
        </div>
      </div>
    </aside>
  );
}
