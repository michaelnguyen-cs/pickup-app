// Phone alerts. Asked for only after someone joins, hosts or follows.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from './api';

let token: string | null = null;

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });
}

/** Never throws. Without permission, alerts still show inside the app. */
export async function turnOnPush(ask: boolean): Promise<void> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (Platform.OS === 'web' || !Device.isDevice || !projectId) return;
  try {
    const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (!granted && !(ask && canAskAgain && (await Notifications.requestPermissionsAsync()).granted)) return;
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('games', { name: 'Game alerts', importance: Notifications.AndroidImportance.HIGH });
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api.savePushToken(token);
  } catch { /* the in-app list still has every alert */ }
}

/** Called before signing out, so the next person on this phone does not get your alerts. */
export async function turnOffPush(): Promise<void> {
  if (token) await api.removePushToken(token).catch(() => undefined);
  token = null;
}

export function onPushTap(open: (gameId: string) => void): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const id = r.notification.request.content.data?.gameId;
    if (typeof id === 'string') open(id);
  });
  return () => sub.remove();
}
