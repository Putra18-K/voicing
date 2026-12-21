import React from 'react';

interface VoicingLogoProps {
  size?: number;
  showWordmark?: boolean;
  showBadge?: boolean;
  className?: string;
}

/**
 * Jet-black rounded square icon featuring a tilted white microphone
 * on a centered vertical stand.
 */
export const VoicingLogo: React.FC<VoicingLogoProps> = ({
  size = 34,
  showWordmark = false,
  showBadge = false,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 rounded-[24%] ring-1 ring-white/15 shadow-sm"
        aria-label="Voicing"
      >
        <rect width="100" height="100" rx="22" fill="#000000" />
        <rect x="44.5" y="55" width="11" height="45" fill="#FFFFFF" />
        <g transform="rotate(-41 50 47)">
          <path
            d="M17 39.5L47 36L47 58L17 54.5C14.8 54.2 13.5 52.5 13.5 50.3L13.5 43.7C13.5 41.5 14.8 39.8 17 39.5Z"
            fill="#FFFFFF"
          />
          <rect x="48.5" y="34" width="4.5" height="26" rx="1.5" fill="#000000" />
          <circle cx="67.5" cy="47" r="15.5" fill="#FFFFFF" />
          <rect x="51.5" y="31" width="3.5" height="32" fill="#000000" />
        </g>
      </svg>

      {showWordmark && (
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[17px] font-bold tracking-[-0.025em] text-white leading-none">
            Voicing
          </span>
          {showBadge && (
            <span className="inline-flex items-center rounded-full bg-[#0a84ff]/15 border border-[#4da3ff]/30 px-2 py-0.5 text-[10px] font-semibold tracking-[0.03em] text-[#4da3ff] leading-none whitespace-nowrap">
              EN · JA
            </span>
          )}
        </div>
      )}
    </div>
  );
};
