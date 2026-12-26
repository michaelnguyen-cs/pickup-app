// Gym floors tell sports apart by the color of the tape. So does Pick-Up.
import type { Sport } from '../lib/api';

export const color = {
  ink: '#14263B', // the lines and the words
  soft: '#526375',
  line: '#CDD7DE',
  floor: '#EEF2F5',
  paper: '#FFFFFF',
  vis: '#E3F03C', // only for Live
  alert: '#B3261E',
  alertWash: '#FBEAE8',
};
export const tape: Record<Sport | 'open', string> = { basketball: '#C8481A', volleyball: '#2460C4', pickleball: '#25783C', open: '#6A57A5' };
export const tapeOf = (sport: Sport | null) => tape[sport ?? 'open'];

export const font = {
  body: 'Barlow_400Regular', medium: 'Barlow_500Medium', strong: 'Barlow_600SemiBold',
  tall: 'BarlowCondensed_600SemiBold', tallest: 'BarlowCondensed_700Bold',
};
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 36 };
export const TOUCH = 48;
export const COLUMN = 560; // the widest a page of text gets
