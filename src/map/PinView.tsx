import { Text, View } from 'react-native';
import { CourtMark } from '../ui/marks';
import { color, font, tapeOf } from '../ui/theme';
import type { Pin } from './pins';

/** Dashed, outlined, filled and bright match the tape in the list, so color is never the only clue. */
export function PinView({ pin, selected }: { pin: Pin; selected: boolean }) {
  if (pin.type === 'court') return <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: color.soft, backgroundColor: color.paper }} />;
  if (pin.type === 'town') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: color.ink, paddingHorizontal: 10, paddingVertical: 5 }}>
        <Text style={{ fontFamily: font.tallest, fontSize: 20, color: color.paper }}>{pin.count}</Text>
        <Text style={{ fontFamily: font.medium, fontSize: 14, color: color.paper }}>{pin.label}</Text>
      </View>
    );
  }
  const paint = tapeOf(pin.sport);
  const filled = pin.state === 'confirmed' || pin.state === 'live';
  return (
    <View style={{ padding: pin.state === 'live' ? 4 : 0, backgroundColor: pin.state === 'live' ? color.vis : 'transparent', transform: [{ scale: selected ? 1.25 : 1 }] }}>
      <View style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: paint, borderStyle: pin.state === 'planned' ? 'dashed' : 'solid', backgroundColor: filled ? paint : color.paper }}>
        <CourtMark sport={pin.sport} size={24} stroke={filled ? color.paper : paint} />
      </View>
      {pin.count > 1 && (
        <View style={{ position: 'absolute', top: -8, right: -8, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: color.ink }}>
          <Text style={{ fontFamily: font.strong, fontSize: 12, color: color.paper }}>{pin.count}</Text>
        </View>
      )}
    </View>
  );
}
export const pinLabel = (pin: Pin) =>
  pin.type === 'town' ? `${pin.label}, ${pin.count} to play` : pin.type === 'court' ? `${pin.label}, court with nothing posted` : `${pin.label}, ${pin.state}, ${pin.count} to play`;
