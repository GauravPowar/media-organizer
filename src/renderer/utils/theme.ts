import type { AccentColorId, CardDensity, UiPreferences } from '@shared/types';

export interface AccentTheme {
  id: AccentColorId;
  label: string;
  primary: string;
  hover: string;
  dark: string;
  muted: string;
  border: string;
  glow: string;
}

export const ACCENT_THEMES: Record<AccentColorId, AccentTheme> = {
  red: {
    id: 'red',
    label: 'Cinema Red',
    primary: '#e50914',
    hover: '#f40612',
    dark: '#b20710',
    muted: 'rgba(229, 9, 20, 0.16)',
    border: 'rgba(229, 9, 20, 0.45)',
    glow: 'rgba(229, 9, 20, 0.38)',
  },
  blue: {
    id: 'blue',
    label: 'Ocean Blue',
    primary: '#2563eb',
    hover: '#3b82f6',
    dark: '#1d4ed8',
    muted: 'rgba(37, 99, 235, 0.18)',
    border: 'rgba(59, 130, 246, 0.48)',
    glow: 'rgba(37, 99, 235, 0.36)',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    primary: '#10b981',
    hover: '#34d399',
    dark: '#059669',
    muted: 'rgba(16, 185, 129, 0.18)',
    border: 'rgba(16, 185, 129, 0.48)',
    glow: 'rgba(16, 185, 129, 0.35)',
  },
  amber: {
    id: 'amber',
    label: 'Warm Amber',
    primary: '#d97706',
    hover: '#f59e0b',
    dark: '#b45309',
    muted: 'rgba(217, 119, 6, 0.18)',
    border: 'rgba(245, 158, 11, 0.48)',
    glow: 'rgba(217, 119, 6, 0.35)',
  },
  violet: {
    id: 'violet',
    label: 'Violet',
    primary: '#7c3aed',
    hover: '#8b5cf6',
    dark: '#6d28d9',
    muted: 'rgba(124, 58, 237, 0.18)',
    border: 'rgba(139, 92, 246, 0.48)',
    glow: 'rgba(124, 58, 237, 0.36)',
  },
};

export const ACCENT_THEME_LIST: AccentTheme[] = Object.values(ACCENT_THEMES);

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  showFileInfoTags: false,
  showDurationBadges: true,
  showCardActionBar: true,
  showMediaTypeBadges: true,
  showRatingsAndYear: true,
  accentColor: 'red',
  cardDensity: 'comfortable',
};

const DENSITY_VARS: Record<
  CardDensity,
  { cardMin: string; carouselMin: string; carouselMax: string; posterMin: string }
> = {
  compact: {
    cardMin: '215px',
    carouselMin: '208px',
    carouselMax: '226px',
    posterMin: '148px',
  },
  comfortable: {
    cardMin: '265px',
    carouselMin: '255px',
    carouselMax: '278px',
    posterMin: '175px',
  },
  large: {
    cardMin: '320px',
    carouselMin: '300px',
    carouselMax: '332px',
    posterMin: '210px',
  },
};

export function applyUiTheme(accentColor: AccentColorId, density: CardDensity): void {
  const theme = ACCENT_THEMES[accentColor] ?? ACCENT_THEMES.red;
  const sizes = DENSITY_VARS[density] ?? DENSITY_VARS.comfortable;
  const root = document.documentElement.style;
  root.setProperty('--accent-red', theme.primary);
  root.setProperty('--accent-red-hover', theme.hover);
  root.setProperty('--accent-red-dark', theme.dark);
  root.setProperty('--accent-red-muted', theme.muted);
  root.setProperty('--accent-red-border', theme.border);
  root.setProperty('--accent-red-glow', theme.glow);
  root.setProperty('--card-min', sizes.cardMin);
  root.setProperty('--carousel-min', sizes.carouselMin);
  root.setProperty('--carousel-max', sizes.carouselMax);
  root.setProperty('--poster-min', sizes.posterMin);
}
