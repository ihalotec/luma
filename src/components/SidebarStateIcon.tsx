import type { SidebarMode } from '../types/chat';

interface SidebarStateIconProps {
  mode: SidebarMode;
  className?: string;
}

export function getSidebarToggleMeta(mode: SidebarMode): { label: string; title: string } {
  if (mode === 'expanded') {
    return {
      label: 'Switch to mini sidebar',
      title: 'Mini sidebar (⌘B)',
    };
  }
  if (mode === 'mini') {
    return {
      label: 'Hide sidebar',
      title: 'Hide sidebar (⌘B)',
    };
  }
  return {
    label: 'Open sidebar',
    title: 'Open sidebar (⌘B)',
  };
}

/**
 * Crisp 3-state ChatGPT-style sidebar toggle icon:
 * - expanded: wide left pane filled with subtle nav lines (click -> mini)
 * - mini: slim left icon rail with vertical dots (click -> hidden)
 * - hidden: open canvas with subtle expand chevron (click -> expanded)
 */
export function SidebarStateIcon({ mode, className = 'h-[18px] w-[18px]' }: SidebarStateIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Outer window frame */}
      <rect
        x="3"
        y="4"
        width="18"
        height="16"
        rx="3.25"
        stroke="currentColor"
        strokeWidth="1.65"
      />

      {mode === 'expanded' && (
        <>
          <path
            d="M3.8 7.25C3.8 5.9 4.9 4.8 6.25 4.8H10.5V19.2H6.25C4.9 19.2 3.8 18.1 3.8 16.75V7.25Z"
            fill="currentColor"
            fillOpacity="0.16"
          />
          <line x1="10.5" y1="4.5" x2="10.5" y2="19.5" stroke="currentColor" strokeWidth="1.65" />
          <line x1="5.75" y1="9" x2="8.5" y2="9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="5.75" y1="12" x2="8.5" y2="12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="5.75" y1="15" x2="7.75" y2="15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}

      {mode === 'mini' && (
        <>
          <path
            d="M3.8 7.25C3.8 5.9 4.9 4.8 6.25 4.8H8V19.2H6.25C4.9 19.2 3.8 18.1 3.8 16.75V7.25Z"
            fill="currentColor"
            fillOpacity="0.14"
          />
          <line x1="8" y1="4.5" x2="8" y2="19.5" stroke="currentColor" strokeWidth="1.65" />
          <circle cx="5.75" cy="8.75" r="0.85" fill="currentColor" />
          <circle cx="5.75" cy="12" r="0.85" fill="currentColor" />
          <circle cx="5.75" cy="15.25" r="0.85" fill="currentColor" />
        </>
      )}

      {mode === 'hidden' && (
        <>
          <line
            x1="8.25"
            y1="5.5"
            x2="8.25"
            y2="18.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray="2 2"
            strokeOpacity="0.55"
          />
          <path
            d="M12.25 9.25L15 12L12.25 14.75"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
