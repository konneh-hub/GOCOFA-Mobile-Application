import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { Stack } from 'expo-router';

import { AnimatedLauncher } from '@/components/animated-launcher';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const handleLayout = useCallback(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <View onLayout={handleLayout} style={styles.container}>
      <Stack screenOptions={{ headerShown: false }} />
      <AnimatedLauncher />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
