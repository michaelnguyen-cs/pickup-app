import { View } from 'react-native';
import { Body, Small } from './kit';
import { space } from './theme';

/** Label and value pairs. Leave a value out only when it does not apply; unknown ones say so. */
export function Facts({ rows }: { rows: ([string, string | null | undefined] | null | false)[] }) {
  return (
    <View style={{ gap: space.m }}>
      {rows.filter((r): r is [string, string] => !!r && !!r[1]).map(([label, value]) => (
        <View key={label} style={{ flexDirection: 'row', gap: space.m }}>
          <Small tone="soft" style={{ width: 96, lineHeight: 23 }}>{label}</Small>
          <Body style={{ flex: 1 }}>{value}</Body>
        </View>
      ))}
    </View>
  );
}
