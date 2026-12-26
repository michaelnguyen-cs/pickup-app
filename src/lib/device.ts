// The few things that need the phone itself.
import { Linking, Platform, Share } from 'react-native';
import * as Location from 'expo-location';

export type Spot = { latitude: number; longitude: number };

/** Asks only when someone taps something that needs it. Null means they said no, or it is off. */
export async function whereAmI(exact = false): Promise<Spot | null> {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return null;
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: exact ? Location.Accuracy.High : Location.Accuracy.Balanced });
    return { latitude: coords.latitude, longitude: coords.longitude };
  } catch { return null; }
}

export const openLink = (url: string) => Linking.openURL(url).catch(() => undefined);
export const directions = ({ latitude, longitude }: Spot) =>
  openLink(Platform.OS === 'ios' ? `https://maps.apple.com/?daddr=${latitude},${longitude}` : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`);

/** Links open on the website, so they work for people who do not have the app. */
export const webLink = (path: string) => `${process.env.EXPO_PUBLIC_WEB_URL ?? (Platform.OS === 'web' ? window.location.origin : 'https://pickup.example')}/${path}`;

/** Returns 'copied' when there was no share menu to open. */
export async function share(message: string, path: string): Promise<'shared' | 'copied'> {
  const url = webLink(path);
  if (Platform.OS === 'web' && !navigator.share) {
    await navigator.clipboard.writeText(`${message} ${url}`);
    return 'copied';
  }
  await Share.share(Platform.OS === 'ios' ? { message, url } : { message: `${message} ${url}` }).catch(() => undefined);
  return 'shared';
}
