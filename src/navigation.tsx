import { Platform, Text } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer, type LinkingOptions, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { nav } from './state/session';
import { color, font } from './ui/theme';
import { AdminScreen } from './screens/admin/AdminScreen';
import { AdminVenueScreen } from './screens/admin/AdminVenueScreen';
import { AreaScreen } from './screens/AreaScreen';
import { CorrectScreen } from './screens/CorrectScreen';
import { GameScreen } from './screens/GameScreen';
import { HostScreen } from './screens/HostScreen';
import { MyGamesScreen } from './screens/MyGamesScreen';
import { ReportScreen } from './screens/ReportScreen';
import { SessionScreen } from './screens/SessionScreen';
import { SignInScreen } from './screens/SignInScreen';
import { TodayScreen } from './screens/TodayScreen';
import { VenueScreen } from './screens/VenueScreen';
import { YouScreen } from './screens/YouScreen';

type Tabs = { Today: undefined; Host: { venueId?: string; venueName?: string } | undefined; MyGames: undefined; You: undefined };
export type Screens = {
  Tabs: NavigatorScreenParams<Tabs> | undefined;
  Area: undefined;
  Venue: { id: string };
  Session: { venueId: string; id: string; date: string };
  Game: { id: string };
  SignIn: { reason?: string } | undefined;
  Report: { gameId: string; playerId?: string; name?: string };
  Correct: { venueId: string; venueName: string; sessionId?: string; date?: string };
  Admin: undefined;
  AdminVenue: { id?: string } | undefined;
};
export type Props<K extends keyof Screens> = NativeStackScreenProps<Screens, K>;

const Stack = createNativeStackNavigator<Screens>();
const Tab = createBottomTabNavigator<Tabs>();

const linking: LinkingOptions<Screens> = {
  prefixes: [Linking.createURL('/'), 'pickup://', ...(process.env.EXPO_PUBLIC_WEB_URL ? [process.env.EXPO_PUBLIC_WEB_URL] : [])],
  config: {
    initialRouteName: 'Tabs',
    screens: {
      Tabs: { screens: { Today: '', Host: 'host', MyGames: 'my-games', You: 'you' } },
      Game: 'game/:id', Venue: 'place/:id', Session: 'place/:venueId/session/:id/:date', Admin: 'admin', AdminVenue: 'admin/place/:id?',
    },
  },
};

const icons = { Today: 'map-pin', Host: 'plus-square', MyGames: 'calendar', You: 'user' } as const;
const names = { Today: 'Today', Host: 'Host', MyGames: 'My games', You: 'You' } as const;

function TabScreens() {
  const { bottom } = useSafeAreaInsets();
  return (
    <Tab.Navigator screenOptions={({ route }) => ({
      headerShown: false, title: names[route.name], tabBarActiveTintColor: color.ink, tabBarInactiveTintColor: color.soft,
      tabBarStyle: { borderTopColor: color.line, backgroundColor: color.paper, height: 72 + bottom, paddingTop: 4, paddingBottom: 8 + bottom }, tabBarLabelStyle: { fontFamily: font.strong, fontSize: 12, lineHeight: 16 },
      tabBarIcon: ({ color: tint, focused }) => <Feather name={icons[route.name]} size={focused ? 24 : 22} color={tint} />,
    })}>
      <Tab.Screen name="Today" component={TodayScreen} />
      <Tab.Screen name="Host" component={HostScreen} />
      <Tab.Screen name="MyGames" component={MyGamesScreen} />
      <Tab.Screen name="You" component={YouScreen} />
    </Tab.Navigator>
  );
}

export function Navigation() {
  return (
    <NavigationContainer ref={nav} linking={linking} documentTitle={{ formatter: (options) => (options?.title ? `${options.title} | Pick-Up` : 'Pick-Up') }}
      theme={{ dark: false, colors: { primary: color.ink, background: color.paper, card: color.paper, text: color.ink, border: color.line, notification: color.alert },
        fonts: { regular: { fontFamily: font.body, fontWeight: '400' }, medium: { fontFamily: font.medium, fontWeight: '500' }, bold: { fontFamily: font.strong, fontWeight: '600' }, heavy: { fontFamily: font.strong, fontWeight: '700' } } }}>
      <Stack.Navigator screenOptions={{ headerTitleStyle: { fontFamily: font.strong, fontSize: 17 }, headerTintColor: color.ink, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal',
        ...(Platform.OS === 'web' ? { headerTitle: ({ children }) => <Text style={{ fontFamily: font.strong, fontSize: 17, color: color.ink }}>{children}</Text> } : {}) }}>
        <Stack.Screen name="Tabs" component={TabScreens} options={{ headerShown: false }} />
        <Stack.Screen name="Venue" component={VenueScreen} options={{ title: 'Place' }} />
        <Stack.Screen name="Session" component={SessionScreen} options={{ title: 'Gym session' }} />
        <Stack.Screen name="Game" component={GameScreen} options={{ title: 'Game' }} />
        <Stack.Screen name="Admin" component={AdminScreen} options={{ title: 'Admin' }} />
        <Stack.Screen name="AdminVenue" component={AdminVenueScreen} options={{ title: 'Edit place' }} />
        <Stack.Group screenOptions={{ presentation: 'modal' }}>
          <Stack.Screen name="Area" component={AreaScreen} options={{ title: 'Where to look' }} />
          <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: 'Sign in' }} />
          <Stack.Screen name="Report" component={ReportScreen} options={{ title: 'Report' }} />
          <Stack.Screen name="Correct" component={CorrectScreen} options={{ title: 'Fix a mistake' }} />
        </Stack.Group>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
