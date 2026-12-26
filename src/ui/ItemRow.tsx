// One thing to play: its time, its tape, and what you need to know before you go.
import { Pressable, Text, View } from 'react-native';
import type { Item } from '../lib/api';
import { clock, timeOf } from '../lib/time';
import { entryLine, itemName, LEVEL_NAME, miles, priceOf, spots, STATE_NAME } from '../lib/words';
import { Body, Small, Strong } from './kit';
import { Tape } from './marks';
import { color, font, space } from './theme';

export function StateWord({ item }: { item: Pick<Item, 'state' | 'people_here'> }) {
  if (item.state !== 'live') return <Small tone="soft">{STATE_NAME[item.state]}</Small>;
  return <Text style={{ fontFamily: font.strong, fontSize: 14, lineHeight: 20, color: color.ink, backgroundColor: color.vis, paddingHorizontal: 6 }}>Live, {item.people_here} here</Text>;
}

export function ItemRow({ item, onPress, meters, selected, showPlace = true }: { item: Item; onPress: () => void; meters?: number | null; selected?: boolean; showPlace?: boolean }) {
  const [time, half] = clock(item.starts_at, item.time_zone);
  const facts = item.kind === 'game' ? [spots(item.players_in!, item.player_limit!), LEVEL_NAME[item.level!], item.price_cents === null ? null : priceOf(item.price_cents)].filter(Boolean).join(', ')
    : item.kind === 'court' ? 'Nothing posted, but people have checked in' : entryLine(item);
  const warning = item.reported_closed ? 'Players say it’s closed today' : item.call_ahead ? `${item.call_ahead}, so call ahead` : item.needs_recheck ? 'Not checked recently' : null;
  const name = itemName(item);
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      accessibilityLabel={`${name}, ${time} ${half}, ${item.venue_name}, ${STATE_NAME[item.state]}. ${facts}${warning ? `. ${warning}` : ''}`}
      style={({ pressed }) => ({ flexDirection: 'row', gap: space.m, paddingVertical: space.m, paddingHorizontal: space.l, backgroundColor: selected || pressed ? color.floor : color.paper })}>
      <View style={{ width: 62, alignItems: 'flex-end' }}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.tallest, fontSize: 30, lineHeight: 30, color: color.ink }}>{time}</Text>
        <Small tone="soft">{item.kind === 'court' ? `${half}, since` : `${half}`}</Small>
      </View>
      <Tape sport={item.sport} state={item.state} />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.s, flexWrap: 'wrap' }}>
          <Strong style={{ fontSize: 17, flexShrink: 1 }}>{name}</Strong>
          <StateWord item={item} />
        </View>
        {showPlace && <Body lines={1}>{item.venue_name}{meters != null ? `, ${miles(meters)}` : `, ${item.town}`}</Body>}
        <Small tone="soft">{facts}{item.kind !== 'court' ? `. Ends ${timeOf(item.ends_at, item.time_zone)}` : ''}</Small>
        {warning && <Small tone="alert">{warning}</Small>}
      </View>
    </Pressable>
  );
}
