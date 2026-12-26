import { useEffect } from 'react';
import { Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold } from '@expo-google-fonts/barlow';
import { BarlowCondensed_600SemiBold, BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onPushTap } from './src/lib/push';
import { Navigation } from './src/navigation';
import { AreaProvider } from './src/state/area';
import { nav, SessionProvider } from './src/state/session';

export default function App() {
  const [fonts, failed] = useFonts({ Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold, BarlowCondensed_600SemiBold, BarlowCondensed_700Bold });
  useEffect(() => onPushTap((id) => { if (nav.isReady()) nav.navigate('Game', { id }); }), []);
  if (!fonts && !failed) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SessionProvider><AreaProvider><Navigation /></AreaProvider></SessionProvider>
    </SafeAreaProvider>
  );
}
