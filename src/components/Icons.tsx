export function TitleLockup() {
  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <svg
        width="74"
        height="54"
        viewBox="0 0 74 54"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="drop-shadow-[0_4px_10px_rgba(22,14,6,0.45)]"
      >
        {/* Royal Crown + Sprouting Seed Motif */}
        <path
          d="M12 41L7 17L23 28L37 9L51 28L67 17L62 41H12Z"
          fill="#D49A24"
          stroke="#543613"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M12 41H62V47C62 48.1 61.1 49 60 49H14C12.9 49 12 48.1 12 47V41Z" fill="#9E6A14" stroke="#543613" strokeWidth="2.2" />
        <circle cx="37" cy="27" r="6" fill="#639A3E" stroke="#2F4F1C" strokeWidth="2" />
        <path d="M37 33V20" stroke="#EAF5D8" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="23" cy="36" r="2.6" fill="#FFF3C7" />
        <circle cx="51" cy="36" r="2.6" fill="#FFF3C7" />
      </svg>
      <h1
        className="font-display text-5xl sm:text-6xl font-bold tracking-tight text-[#fff8e6]"
        style={{
          textShadow: '0 3px 18px rgba(24, 16, 8, 0.72), 0 1px 0 rgba(80, 52, 18, 0.9)',
          textWrap: 'balance',
        }}
      >
        Takhta Benih
      </h1>
    </div>
  );
}

export function ResourceIcon({ kind, size = 15 }: { kind: 'coin' | 'wood' | 'stone' | 'food' | 'gold'; size?: number }) {
  if (kind === 'coin') {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="8" fill="#E6B234" stroke="#78500D" strokeWidth="1.8" />
        <circle cx="10" cy="10" r="4.8" stroke="#FFF2B8" strokeWidth="1.2" opacity="0.85" />
      </svg>
    );
  }
  if (kind === 'wood') {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <rect x="2.5" y="6" width="15" height="8" rx="3" fill="#9A6536" stroke="#4D2F15" strokeWidth="1.7" />
        <ellipse cx="15" cy="10" rx="2" ry="3.8" fill="#D9A874" stroke="#4D2F15" strokeWidth="1.3" />
      </svg>
    );
  }
  if (kind === 'stone') {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M4 14L5.5 7.5L11 4.5L16.5 8L15.5 14.5L9.5 16L4 14Z" fill="#92999E" stroke="#3F454A" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M6.5 8L11 5.8L14 8" stroke="#DFE5E8" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'food') {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M10 16C14 14.5 15.5 10.5 15 5C10 5 6 7 4.8 11C4.2 13 6.2 15.5 10 16Z" fill="#6AA844" stroke="#2F541B" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M10 15.5L10.5 8.5" stroke="#DCF0C5" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3.5 14L6 7H14L16.5 14H3.5Z" fill="#EBB434" stroke="#754D0C" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M7 9.5H13" stroke="#FFF2BD" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
