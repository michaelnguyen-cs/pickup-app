import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { words } from '../lib/words';
import type { Load } from '../lib/useLoad';
import { color, COLUMN, font, space, TOUCH } from './theme';

// ── Words ─────────────────────────────────────────────────────────────────
type TProps = { children: ReactNode; style?: StyleProp<TextStyle>; lines?: number; tone?: 'ink' | 'soft' | 'alert' | 'paper' };
const tones = { ink: color.ink, soft: color.soft, alert: color.alert, paper: color.paper };
const make = (base: TextStyle, heading = false) => function T({ children, style, lines, tone = 'ink' }: TProps) {
  return <Text numberOfLines={lines} accessibilityRole={heading ? 'header' : undefined} maxFontSizeMultiplier={1.8} style={[base, { color: tones[tone] }, style]}>{children}</Text>;
};
export const Title = make({ fontFamily: font.tallest, fontSize: 32, lineHeight: 34 }, true);
export const Heading = make({ fontFamily: font.tall, fontSize: 22, lineHeight: 26 }, true);
export const Body = make({ fontFamily: font.body, fontSize: 16, lineHeight: 23 });
export const Strong = make({ fontFamily: font.strong, fontSize: 16, lineHeight: 22 });
export const Small = make({ fontFamily: font.body, fontSize: 14, lineHeight: 19 });

// ── Buttons ───────────────────────────────────────────────────────────────
type ButtonProps = { label: string; onPress: () => unknown; kind?: 'main' | 'plain' | 'danger'; disabled?: boolean; style?: StyleProp<ViewStyle>; hint?: string };
/** Stays busy until the action finishes, so a double tap cannot send twice. */
export function Button({ label, onPress, kind = 'main', disabled, style, hint }: ButtonProps) {
  const [busy, setBusy] = useState(false);
  const off = disabled || busy;
  const text = kind === 'main' ? color.paper : kind === 'danger' ? color.alert : color.ink;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled: off, busy }} disabled={off}
      onPress={async () => { setBusy(true); try { await onPress(); } finally { setBusy(false); } }}
      style={({ pressed }) => [styles.button, kind === 'main' ? styles.main : styles.plain, kind === 'danger' && { borderColor: color.alert }, disabled && { opacity: 0.4 }, pressed && { opacity: 0.75 }, style]}
    >
      {busy ? <ActivityIndicator color={text} /> : <Text maxFontSizeMultiplier={1.6} style={[styles.buttonText, { color: text }]}>{label}</Text>}
    </Pressable>
  );
}
export function Link({ label, onPress, tone = 'ink', style }: { label: string; onPress: () => unknown; tone?: 'ink' | 'alert' | 'soft'; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => void onPress()} hitSlop={6} style={({ pressed }) => [{ minHeight: 40, justifyContent: 'center' }, pressed && { opacity: 0.6 }, style]}>
      <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: font.strong, fontSize: 15, color: tones[tone], textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
}

// ── Choices ───────────────────────────────────────────────────────────────
type ChipProps = { label: string; on: boolean; onPress: () => void; mark?: ReactNode; paint?: string; role?: 'radio' | 'checkbox' };
export function Chip({ label, on, onPress, mark, paint = color.ink, role = 'radio' }: ChipProps) {
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityState={{ checked: on, selected: on }} onPress={onPress}
      style={({ pressed }) => [styles.chip, on ? { backgroundColor: paint, borderColor: paint } : null, pressed && { opacity: 0.75 }]}>
      {mark}
      <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: font.medium, fontSize: 15, color: on ? color.paper : color.ink }}>{label}</Text>
    </Pressable>
  );
}
export function Choices<T extends string | number>({ label, options, value, onChange, names }: { label?: string; options: readonly T[]; value: T | null; onChange: (v: T) => void; names: (v: T) => string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.s }}>
      {label && <Strong>{label}</Strong>}
      <View style={styles.wrap}>{options.map((o) => <Chip key={o} label={names(o)} on={o === value} onPress={() => onChange(o)} />)}</View>
    </View>
  );
}
export function Toggle({ label, detail, on, onPress }: { label: string; detail?: string; on: boolean; onPress: (on: boolean) => unknown }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={() => void onPress(!on)} style={styles.toggle}>
      <View style={{ flex: 1 }}><Body>{label}</Body>{detail && <Small tone="soft">{detail}</Small>}</View>
      <View style={[styles.track, on && { backgroundColor: color.ink, borderColor: color.ink }]}><View style={[styles.knob, on && { alignSelf: 'flex-end', backgroundColor: color.paper }]} /></View>
    </Pressable>
  );
}
export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const step = (by: number, name: string, sign: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${label}`} disabled={value + by < min || value + by > max} onPress={() => onChange(value + by)}
      style={({ pressed }) => [styles.step, (value + by < min || value + by > max) && { opacity: 0.3 }, pressed && { backgroundColor: color.floor }]}>
      <Text style={{ fontFamily: font.strong, fontSize: 22, color: color.ink }}>{sign}</Text>
    </Pressable>
  );
  return (
    <View style={styles.toggle}>
      <Body style={{ flex: 1 }}>{label}</Body>
      {step(-1, 'Fewer', '−')}
      <Text accessibilityLiveRegion="polite" style={{ fontFamily: font.tallest, fontSize: 28, minWidth: 40, textAlign: 'center', color: color.ink }}>{value}</Text>
      {step(1, 'More', '+')}
    </View>
  );
}
export function Field({ label, hint, error, ...input }: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Strong>{label}</Strong>
      <TextInput accessibilityLabel={label} placeholderTextColor={color.soft} maxFontSizeMultiplier={1.6} {...input}
        onFocus={(e) => { setFocused(true); input.onFocus?.(e); }} onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
        style={[styles.input, input.multiline && { minHeight: 88, paddingTop: space.m, textAlignVertical: 'top' }, focused && { borderColor: color.ink, borderWidth: 2, paddingHorizontal: space.m - 1 }, input.style]} />
      {error ? <Small tone="alert">{error}</Small> : hint ? <Small tone="soft">{hint}</Small> : null}
    </View>
  );
}

// ── Pages ─────────────────────────────────────────────────────────────────
type PageProps = { children: ReactNode; footer?: ReactNode; onRefresh?: () => Promise<unknown>; top?: boolean };
export function Page({ children, footer, onRefresh, top }: PageProps) {
  const insets = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: color.paper }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
        refreshControl={onRefresh && Platform.OS !== 'web' ? <RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await onRefresh(); setPulling(false); }} /> : undefined}
        contentContainerStyle={[styles.page, { paddingTop: (top ? insets.top : 0) + space.l, paddingBottom: (footer ? 0 : insets.bottom) + space.xxl }]}>
        {children}
      </ScrollView>
      {footer && <View style={[styles.footer, { paddingBottom: insets.bottom + space.m }]}><View style={styles.footerInner}>{footer}</View></View>}
    </View>
  );
}
export const Section = ({ title, children }: { title?: string; children: ReactNode }) => <View style={{ gap: space.m }}>{title && <Heading>{title}</Heading>}{children}</View>;
export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.s }, style]}>{children}</View>;
export const Rule = () => <View style={{ height: 1, backgroundColor: color.line }} />;
export function Notice({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'alert' }) {
  return <View accessibilityLiveRegion="polite" style={{ padding: space.m, backgroundColor: tone === 'alert' ? color.alertWash : color.floor }}>{typeof children === 'string' ? <Body tone={tone === 'alert' ? 'alert' : 'ink'}>{children}</Body> : children}</View>;
}
/** The first load, a failed load, or the page. A failed refresh keeps showing what was there. */
export function Loaded<T>({ load, missing, children }: { load: Load<T>; missing?: string; children: (data: NonNullable<T>) => ReactNode }) {
  if (load.data !== undefined && load.data !== null) return <>{children(load.data as NonNullable<T>)}</>;
  if (load.error) return <Page><Notice tone="alert">{words(load.error)}</Notice><Button label="Try again" kind="plain" onPress={load.reload} /></Page>;
  if (load.data === null) return <Page><Heading>Not found</Heading><Body>{missing ?? 'This page isn’t available any more.'}</Body></Page>;
  return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.paper }}><ActivityIndicator color={color.ink} accessibilityLabel="Loading" /></View>;
}
export const wrapStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: space.s } as const;

const styles = StyleSheet.create({
  button: { minHeight: TOUCH, paddingHorizontal: space.l, paddingVertical: space.s, borderRadius: 4, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  main: { backgroundColor: color.ink, borderColor: color.ink },
  plain: { backgroundColor: color.paper, borderColor: color.ink },
  buttonText: { fontFamily: font.strong, fontSize: 17, textAlign: 'center' },
  chip: { minHeight: 40, paddingHorizontal: space.m, borderRadius: 4, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.paper, flexDirection: 'row', alignItems: 'center', gap: 6 },
  wrap: wrapStyle,
  toggle: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.m },
  track: { width: 50, height: 30, borderRadius: 15, borderWidth: 2, borderColor: color.soft, padding: 3 },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: color.soft },
  step: { width: TOUCH, height: TOUCH, borderRadius: 4, borderWidth: 1.5, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: TOUCH, borderWidth: 1.5, borderColor: color.soft, borderRadius: 4, paddingHorizontal: space.m, fontFamily: font.body, fontSize: 17, color: color.ink, backgroundColor: color.paper },
  page: { width: '100%', maxWidth: COLUMN, alignSelf: 'center', paddingHorizontal: space.l, gap: space.xl },
  footer: { borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.paper, paddingTop: space.m, paddingHorizontal: space.l },
  footerInner: { width: '100%', maxWidth: COLUMN - space.l * 2, alignSelf: 'center', gap: space.s },
});
