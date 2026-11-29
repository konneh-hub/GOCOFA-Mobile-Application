import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';

import { AuthApiError, getCurrentUser } from '@/lib/auth-api';
import { clearAuthSession, getAuthSession } from '@/lib/auth-session';
import { getAdminDirectory } from '@/lib/admin-api';
import type { AdminDirectoryRole, AdminDirectoryUser } from '@/lib/admin-api';

type AdminView = 'dashboard' | AdminDirectoryRole;

const directoryConfig: Record<
  AdminDirectoryRole,
  { title: string; description: string; route: '/admin/users' | '/admin/agents' | '/admin/field-officers' }
> = {
  user: {
    title: 'Users',
    description: 'Browse standard Gocofa accounts.',
    route: '/admin/users',
  },
  agent: {
    title: 'Agents',
    description: 'Browse registered agents.',
    route: '/admin/agents',
  },
  field_officer: {
    title: 'Field officers',
    description: 'Browse registered field officers.',
    route: '/admin/field-officers',
  },
};

function roleLabel(role: AdminDirectoryRole) {
  return role === 'field_officer' ? 'Field officer' : role === 'agent' ? 'Agent' : 'User';
}

export function AdminScreen({ view }: { view: AdminView }) {
  const router = useRouter();
  const [adminName, setAdminName] = useState('');
  const [users, setUsers] = useState<AdminDirectoryUser[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const loadScreen = useCallback(async (refresh = false, initial = false) => {
    if (refresh) {
      setIsRefreshing(true);
    } else if (!initial) {
      setIsLoading(true);
    }
    if (!initial) setError(null);

    try {
      const session = await getAuthSession();
      if (!session) {
        router.replace('/');
        return;
      }

      const profile = await getCurrentUser(session.token);
      if (profile.role !== 'admin') {
        router.replace('/home');
        return;
      }

      setAdminName(profile.fullName);
      if (view !== 'dashboard') {
        setUsers(await getAdminDirectory(session.token, view));
      }
    } catch (loadError) {
      if (loadError instanceof AuthApiError && loadError.status === 401) {
        try {
          await clearAuthSession();
          router.replace('/');
        } catch (clearError) {
          setError(
            clearError instanceof Error
              ? clearError.message
              : 'Unable to clear the expired session.',
          );
        }
      } else {
        setError(loadError instanceof Error ? loadError.message : 'Unable to load this screen.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [router, view]);

  useEffect(() => {
    void Promise.resolve().then(() => loadScreen(false, true));
  }, [loadScreen]);

  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((user) =>
      [user.fullName, user.email, user.phone].some((value) =>
        value?.toLowerCase().includes(query),
      ),
    );
  }, [search, users]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setError(null);
    try {
      await clearAuthSession();
      router.replace('/');
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Unable to sign out.');
      setIsSigningOut(false);
    }
  };

  const directoryRole = view === 'dashboard' ? null : view;
  const pageTitle = directoryRole ? directoryConfig[directoryRole].title : 'Admin dashboard';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => void loadScreen(true)}
            refreshing={isRefreshing}
            tintColor={colors.blue}
          />
        }>
        <View style={styles.content}>
          <View style={styles.topBar}>
            {directoryRole ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/admin')}
                style={styles.backButton}>
                <Text style={styles.backLabel}>‹  Admin</Text>
              </Pressable>
            ) : (
              <Text style={styles.brand}>GOCOFA</Text>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={isSigningOut}
              onPress={() => void handleSignOut()}
              style={styles.signOutButton}>
              <Text style={styles.signOutLabel}>{isSigningOut ? 'Signing out…' : 'Sign out'}</Text>
            </Pressable>
          </View>

          {isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.blue} size="large" />
            </View>
          ) : (
            <>
              <View style={styles.heading}>
                <Text style={styles.eyebrow}>ADMINISTRATION</Text>
                <Text style={styles.title}>
                  {directoryRole ? pageTitle : `Welcome, ${adminName}`}
                </Text>
                <Text style={styles.subtitle}>
                  {directoryRole
                    ? directoryConfig[directoryRole].description
                    : 'Manage the people and roles across your Gocofa workspace.'}
                </Text>
              </View>

              {error && (
                <View accessibilityLiveRegion="polite" style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                  <Pressable onPress={() => void loadScreen()}>
                    <Text style={styles.retryLabel}>Try again</Text>
                  </Pressable>
                </View>
              )}

              {!error && directoryRole ? (
                <View style={styles.directory}>
                  <View style={styles.directoryHeading}>
                    <Text style={styles.sectionTitle}>Directory</Text>
                    <Text style={styles.count}>{users.length}</Text>
                  </View>
                  <TextInput
                    accessibilityLabel={`Search ${pageTitle.toLowerCase()}`}
                    autoCapitalize="none"
                    onChangeText={setSearch}
                    placeholder="Search by name or contact"
                    placeholderTextColor={colors.muted}
                    returnKeyType="search"
                    style={styles.searchInput}
                    value={search}
                  />
                  {visibleUsers.length === 0 ? (
                    <View style={styles.emptyState}>
                      <Text style={styles.emptyTitle}>
                        {users.length === 0 ? `No ${pageTitle.toLowerCase()} yet` : 'No matches'}
                      </Text>
                      <Text style={styles.emptyText}>
                        {users.length === 0
                          ? 'Accounts assigned this role will appear here.'
                          : 'Try a different name, email, or phone number.'}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.userList}>
                      {visibleUsers.map((user) => (
                        <View key={user.id} style={styles.userCard}>
                          <View style={styles.avatar}>
                            <Text style={styles.avatarLabel}>
                              {user.fullName.trim().charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={styles.userDetails}>
                            <Text numberOfLines={1} style={styles.userName}>
                              {user.fullName}
                            </Text>
                            <Text numberOfLines={1} style={styles.userContact}>
                              {user.email ?? user.phone}
                            </Text>
                          </View>
                          <Text style={styles.roleBadge}>{roleLabel(user.role)}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ) : null}

              {!error && view === 'dashboard' && (
                <View style={styles.directoryCards}>
                  {(Object.keys(directoryConfig) as AdminDirectoryRole[]).map((role) => {
                    const item = directoryConfig[role];
                    return (
                      <Pressable
                        accessibilityRole="button"
                        key={role}
                        onPress={() => router.push(item.route)}
                        style={({ pressed }) => [styles.directoryCard, pressed && styles.pressed]}>
                        <View style={styles.cardIcon}>
                          <Text style={styles.cardIconLabel}>
                            {role === 'field_officer' ? 'F' : role === 'agent' ? 'A' : 'U'}
                          </Text>
                        </View>
                        <View style={styles.cardCopy}>
                          <Text style={styles.cardTitle}>{item.title}</Text>
                          <Text style={styles.cardDescription}>{item.description}</Text>
                        </View>
                        <Text style={styles.cardArrow}>›</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const colors = {
  blue: '#123C91',
  dark: '#17243A',
  muted: '#68758A',
  border: '#E4EAF2',
  background: '#F6F8FC',
  white: '#FFFFFF',
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  topBar: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingRight: 12,
  },
  backLabel: {
    color: colors.blue,
    fontSize: 15,
    fontWeight: '700',
  },
  signOutButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  signOutLabel: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  heading: {
    marginTop: 28,
    marginBottom: 24,
    gap: 7,
  },
  eyebrow: {
    color: colors.blue,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  title: {
    color: colors.dark,
    fontSize: 29,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  loading: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
  },
  directoryCards: {
    gap: 12,
  },
  directoryCard: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: {
    opacity: 0.75,
  },
  cardIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#EAF0FC',
  },
  cardIconLabel: {
    color: colors.blue,
    fontSize: 18,
    fontWeight: '800',
  },
  cardCopy: {
    flex: 1,
    marginLeft: 14,
    gap: 4,
  },
  cardTitle: {
    color: colors.dark,
    fontSize: 16,
    fontWeight: '700',
  },
  cardDescription: {
    color: colors.muted,
    fontSize: 13,
  },
  cardArrow: {
    color: colors.muted,
    fontSize: 28,
    marginLeft: 8,
  },
  directory: {
    gap: 14,
  },
  directoryHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: colors.dark,
    fontSize: 18,
    fontWeight: '700',
  },
  count: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '700',
  },
  searchInput: {
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    color: colors.dark,
    fontSize: 15,
  },
  userList: {
    gap: 10,
  },
  userCard: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  avatar: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: '#EAF0FC',
  },
  avatarLabel: {
    color: colors.blue,
    fontSize: 16,
    fontWeight: '800',
  },
  userDetails: {
    flex: 1,
    marginHorizontal: 12,
    gap: 4,
  },
  userName: {
    color: colors.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  userContact: {
    color: colors.muted,
    fontSize: 12,
  },
  roleBadge: {
    overflow: 'hidden',
    color: colors.blue,
    backgroundColor: '#EAF0FC',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    fontSize: 11,
    fontWeight: '700',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 40,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: {
    color: colors.dark,
    fontSize: 16,
    fontWeight: '700',
  },
  emptyText: {
    marginTop: 7,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  errorBox: {
    gap: 8,
    padding: 16,
    borderRadius: 14,
    backgroundColor: '#FEF3F2',
  },
  errorText: {
    color: '#B42318',
    fontSize: 14,
    lineHeight: 20,
  },
  retryLabel: {
    color: colors.blue,
    fontSize: 14,
    fontWeight: '700',
  },
});
