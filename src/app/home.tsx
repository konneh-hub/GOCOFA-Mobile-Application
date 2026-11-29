import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';

import { AuthApiError, getCurrentUser } from '@/lib/auth-api';
import type { AuthUser } from '@/lib/auth-api';
import { clearAuthSession, getAuthSession } from '@/lib/auth-session';

export default function HomeScreen() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const session = await getAuthSession();
        if (!session) {
          router.replace('/');
          return;
        }
        const profile = await getCurrentUser(session.token);
        if (active) {
          if (profile.role === 'admin') {
            router.replace('/admin');
            return;
          }
          setUser(profile);
        }
      } catch (loadError) {
        if (loadError instanceof AuthApiError && loadError.status === 401) {
          try {
            await clearAuthSession();
            router.replace('/');
          } catch (clearError) {
            if (active) {
              setError(
                clearError instanceof Error
                  ? clearError.message
                  : 'Unable to clear the expired session.',
              );
            }
          }
          return;
        }
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load your profile.');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void loadProfile();
    return () => {
      active = false;
    };
  }, [router]);

  const handleSignOut = useCallback(async () => {
    setIsSigningOut(true);
    setError(null);
    try {
      await clearAuthSession();
      router.replace('/');
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Unable to sign out.');
      setIsSigningOut(false);
    }
  }, [router]);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.content}>
        {isLoading ? (
          <ActivityIndicator color="#123C91" size="large" />
        ) : (
          <>
            <Text style={styles.eyebrow}>GOCOFA</Text>
            <Text style={styles.title}>
              {user ? `Welcome, ${user.fullName}` : 'Your account'}
            </Text>
            <Text style={styles.subtitle}>
              {user?.email ?? user?.phone ?? 'Your profile is not available right now.'}
            </Text>
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable
              disabled={isSigningOut}
              onPress={handleSignOut}
              style={({ pressed }) => [
                styles.signOutButton,
                (pressed || isSigningOut) && styles.pressedButton,
              ]}>
              <Text style={styles.signOutLabel}>
                {isSigningOut ? 'Signing out...' : 'Sign out'}
              </Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F6F8FC',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  eyebrow: {
    color: '#123C91',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2,
  },
  title: {
    marginTop: 16,
    color: '#17243A',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 8,
    color: '#68758A',
    fontSize: 16,
    textAlign: 'center',
  },
  error: {
    marginTop: 18,
    color: '#B42318',
    textAlign: 'center',
  },
  signOutButton: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'stretch',
    marginTop: 32,
    borderRadius: 14,
    backgroundColor: '#123C91',
  },
  pressedButton: {
    opacity: 0.8,
  },
  signOutLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
