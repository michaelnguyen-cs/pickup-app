// Each sport is drawn as the lines on its own court.
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import type { Sport, State } from '../lib/api';
import { color, tapeOf } from './theme';

export function CourtMark({ sport, size = 24, stroke }: { sport: Sport | null; size?: number; stroke?: string }) {
  const line = { stroke: stroke ?? tapeOf(sport), strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {sport === 'basketball' && <>
        <Path d="M3 3h18M8 3v10h8V3M3.5 3v4c0 6.5 3.5 13 8.5 13s8.5-6.5 8.5-13V3" {...line} />
        <Path d="M8 13a4 4 0 0 0 8 0" {...line} />
      </>}
      {sport === 'volleyball' && <>
        <Rect x={3} y={6} width={18} height={12} {...line} />
        <Line x1={12} y1={3} x2={12} y2={21} {...line} strokeWidth={2.6} />
        <Path d="M9 6v12M15 6v12" {...line} strokeWidth={1.2} />
      </>}
      {sport === 'pickleball' && <>
        <Rect x={2.5} y={6} width={19} height={12} {...line} />
        <Line x1={12} y1={4} x2={12} y2={20} {...line} strokeWidth={2.4} />
        <Path d="M8 6v12M16 6v12M2.5 12H8M16 12h5.5" {...line} />
      </>}
      {sport === null && <>
        <Rect x={2.5} y={5} width={19} height={14} {...line} />
        <Line x1={12} y1={5} x2={12} y2={19} {...line} />
        <Circle cx={12} cy={12} r={3.2} {...line} />
      </>}
    </Svg>
  );
}

/** How sure we are, in tape: dashed is planned, solid is scheduled, wide is confirmed, wide with a bright core is live. */
export function Tape({ sport, state }: { sport: Sport | null; state: State }) {
  const paint = tapeOf(sport);
  if (state === 'planned') {
    return <View style={{ width: 12, alignItems: 'center', justifyContent: 'space-between' }}>{[0, 1, 2, 3].map((i) => <View key={i} style={{ width: 5, flex: 1, marginVertical: 2.5, backgroundColor: paint }} />)}</View>;
  }
  const width = state === 'scheduled' ? 5 : 12;
  return (
    <View style={{ width: 12, alignItems: 'center' }}>
      <View style={{ flex: 1, width, backgroundColor: paint, alignItems: 'center' }}>
        {state === 'live' && <View style={{ flex: 1, width: 4, backgroundColor: color.vis }} />}
      </View>
    </View>
  );
}
