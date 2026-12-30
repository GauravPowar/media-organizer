import type { AvatarStyleId } from '@shared/types';

interface ProfileAvatarProps {
  styleId: AvatarStyleId;
  color: string;
  size?: number;
  isKids?: boolean;
  borderRadius?: number;
}

export function ProfileAvatar({
  styleId,
  color,
  size = 36,
  isKids = false,
  borderRadius,
}: ProfileAvatarProps) {
  const radius = borderRadius ?? Math.max(6, Math.round(size * 0.14));

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `linear-gradient(155deg, ${color} 0%, ${darkenHex(color, 0.28)} 100%)`,
        position: 'relative',
        overflow: 'hidden',
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
      }}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        style={{ display: 'block' }}
        aria-hidden="true"
      >
        <circle cx="82" cy="18" r="28" fill="rgba(255,255,255,0.12)" />
        {renderFace(styleId)}
      </svg>

      {isKids && size >= 52 && (
        <span
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: Math.max(4, Math.round(size * 0.06)),
            padding: '1px 7px',
            borderRadius: 4,
            background: 'rgba(15, 15, 15, 0.85)',
            color: '#facc15',
            fontSize: Math.max(9, Math.round(size * 0.095)),
            fontWeight: 900,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            lineHeight: 1.35,
          }}
        >
          KIDS
        </span>
      )}
    </div>
  );
}

function renderFace(styleId: AvatarStyleId) {
  switch (styleId) {
    case 'classic-smile':
      return (
        <>
          <circle cx="30" cy="40" r="6.5" fill="#fff" />
          <circle cx="70" cy="40" r="6.5" fill="#fff" />
          <path
            d="M27 62 Q50 82 74 60"
            fill="none"
            stroke="#fff"
            strokeWidth="7"
            strokeLinecap="round"
          />
        </>
      );
    case 'sunglasses':
      return (
        <>
          <rect x="16" y="30" width="28" height="17" rx="5" fill="#111" />
          <rect x="56" y="30" width="28" height="17" rx="5" fill="#111" />
          <rect x="44" y="36" width="12" height="5" fill="#111" />
          <path d="M20 34 L34 34" stroke="rgba(255,255,255,0.4)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M60 34 L74 34" stroke="rgba(255,255,255,0.4)" strokeWidth="2.5" strokeLinecap="round" />
          <path
            d="M32 66 Q50 78 68 62"
            fill="none"
            stroke="#fff"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        </>
      );
    case 'visor':
      return (
        <>
          <rect x="18" y="31" width="64" height="18" rx="9" fill="#111827" />
          <rect x="26" y="36" width="48" height="8" rx="4" fill="#38bdf8" />
          <path
            d="M34 65 L66 65"
            stroke="#fff"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        </>
      );
    case 'whiskers':
      return (
        <>
          <polygon points="20,30 31,14 39,30" fill="rgba(255,255,255,0.9)" />
          <polygon points="80,30 69,14 61,30" fill="rgba(255,255,255,0.9)" />
          <circle cx="33" cy="45" r="5.5" fill="#fff" />
          <circle cx="67" cy="45" r="5.5" fill="#fff" />
          <polygon points="45,56 55,56 50,62" fill="#fff" />
          <path d="M16 58 L36 60 M16 66 L36 64 M84 58 L64 60 M84 66 L64 64" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M38 69 Q50 78 62 69" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
        </>
      );
    case 'robot':
      return (
        <>
          <line x1="50" y1="14" x2="50" y2="25" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
          <circle cx="50" cy="13" r="5" fill="#fff" />
          <rect x="20" y="28" width="60" height="48" rx="12" fill="none" stroke="#fff" strokeWidth="6" />
          <rect x="31" y="42" width="12" height="10" rx="3" fill="#fff" />
          <rect x="57" y="42" width="12" height="10" rx="3" fill="#fff" />
          <line x1="35" y1="64" x2="65" y2="64" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" />
        </>
      );
    case 'bolt':
      return (
        <>
          <polygon
            points="56,16 28,56 49,56 43,84 72,44 51,44"
            fill="#fff"
          />
        </>
      );
    case 'star':
      return (
        <>
          <polygon
            points="50,18 59,39 82,41 64,56 70,79 50,67 30,79 36,56 18,41 41,39"
            fill="#fff"
          />
        </>
      );
    case 'minimal':
    default:
      return (
        <>
          <circle cx="32" cy="43" r="5.5" fill="#fff" />
          <circle cx="68" cy="43" r="5.5" fill="#fff" />
          <path d="M36 64 Q50 74 64 64" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
        </>
      );
  }
}

function darkenHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#1a1a1a';
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}
