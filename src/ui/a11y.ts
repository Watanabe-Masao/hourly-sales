// 操作の共通部品
import type { KeyboardEvent } from 'react';

/** タップできる行や図形（キーボードの Enter・スペースでも押せる） */
export const tapRow = (fn: () => void) => ({
  onClick: fn, tabIndex: 0, role: 'button' as const,
  onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
});
