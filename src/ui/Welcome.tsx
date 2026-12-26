import { Pressable, Text, View } from 'react-native';
import { SPORT_NAME, SPORTS } from '../lib/words';
import type { Sport } from '../lib/api';
import { useArea } from '../state/area';
import { AreaPicker } from './AreaPicker';
import { Body, Heading, Page, Section, Title } from './kit';
import { CourtMark } from './marks';
import { color, font, space, tape } from './theme';

/** First open: pick sports, say where, and you're in. */
export function Welcome() {
  const { sports, save } = useArea();
  const flip = (s: Sport) => save({ sports: sports.includes(s) ? sports.filter((x) => x !== s) : [...sports, s] });
  return (
    <Page top>
      <View style={{ gap: space.s, paddingTop: space.xl }}>
        <Title style={{ fontSize: 48, lineHeight: 48 }}>{'Find a game.\nShow up. Play.'}</Title>
        <Body>Open gym times and pickup games near you. No account needed to look.</Body>
      </View>
      <Section title="What do you play?">
        <View style={{ gap: space.s }}>
          {SPORTS.map((s) => {
            const on = sports.includes(s);
            return (
              <Pressable key={s} accessibilityRole="checkbox" accessibilityLabel={SPORT_NAME[s]} accessibilityState={{ checked: on }} onPress={() => flip(s)}
                style={({ pressed }) => ({ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingRight: space.l, backgroundColor: on ? tape[s] : color.floor, opacity: pressed ? 0.8 : 1 })}>
                <View style={{ width: 8, alignSelf: 'stretch', backgroundColor: tape[s] }} />
                <CourtMark sport={s} size={34} stroke={on ? color.paper : tape[s]} />
                <Text style={{ flex: 1, fontFamily: font.tall, fontSize: 26, color: on ? color.paper : color.ink }}>{SPORT_NAME[s]}</Text>
                {on && <Text style={{ fontFamily: font.strong, fontSize: 15, color: color.paper }}>Selected</Text>}
              </Pressable>
            );
          })}
        </View>
      </Section>
      <View style={{ gap: space.m }}>
        <Heading>Where do you play?</Heading>
        <AreaPicker onPick={(area) => save({ area })} />
      </View>
    </Page>
  );
}
