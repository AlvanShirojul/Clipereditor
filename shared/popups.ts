export const POPUP_ICONS = [
  'sparkles',
  'flame',
  'zap',
  'check',
  'star',
  'arrow-up',
  'eye',
  'heart',
  'target',
  'money',
  'rocket',
  'clock',
  'alert',
  'thumb',
  'play',
  'trending',
] as const;

export type PopupIcon = (typeof POPUP_ICONS)[number];

export const POPUP_ICON_LABEL: Record<PopupIcon, string> = {
  sparkles: 'Sparkles',
  flame: 'Flame',
  zap: 'Zap',
  check: 'Check',
  star: 'Star',
  'arrow-up': 'Arrow Up',
  eye: 'Eye',
  heart: 'Heart',
  target: 'Target',
  money: 'Money',
  rocket: 'Rocket',
  clock: 'Clock',
  alert: 'Alert',
  thumb: 'Thumb',
  play: 'Play',
  trending: 'Trending',
};

export const POPUP_THEMES = ['lime', 'violet', 'cyan', 'amber', 'red', 'dark'] as const;
export type PopupTheme = (typeof POPUP_THEMES)[number];
