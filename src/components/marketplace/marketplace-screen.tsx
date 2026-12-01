import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link, useRouter } from 'expo-router';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthApiError, getCurrentUser } from '@/lib/auth-api';
import {
  clearAuthSession,
  getAuthSession,
  getSignedInHomeRoute,
} from '@/lib/auth-session';
import { createMarketplaceOrder, getMarketplaceProducts } from '@/lib/product-api';
import type { MarketplaceOrderRequest, MarketplaceProduct } from '@/lib/product-api';

const colors = {
  blue: '#123C91',
  dark: '#17243A',
  muted: '#68758A',
  border: '#D9E1ED',
  background: '#F6F8FC',
  white: '#FFFFFF',
  green: '#087443',
  paleGreen: '#E8F5EE',
  red: '#B42318',
};

function formatAmount(amount: number) {
  return `Le ${amount.toLocaleString('en-SL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function MarketplaceScreen() {
  const router = useRouter();
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accountState, setAccountState] = useState<'checking' | 'guest' | 'user'>('checking');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [orderQuantities, setOrderQuantities] = useState<Record<string, string>>({});
  const [submittingProductCode, setSubmittingProductCode] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<MarketplaceOrderRequest | null>(null);

  const loadAccount = useCallback(async () => {
    setAccountState('checking');
    setAccountError(null);
    try {
      const session = await getAuthSession();
      if (!session) {
        setSessionToken(null);
        setAccountState('guest');
        return;
      }

      let profile;
      try {
        profile = await getCurrentUser(session.token);
      } catch (profileError) {
        if (profileError instanceof AuthApiError && profileError.status === 401) {
          await clearAuthSession();
          setSessionToken(null);
          setAccountState('guest');
          return;
        }
        throw profileError;
      }

      if (profile.role !== 'user') {
        router.replace(getSignedInHomeRoute(profile.role));
        return;
      }
      setSessionToken(session.token);
      setAccountState('user');
    } catch (accountLoadError) {
      setAccountError(
        accountLoadError instanceof Error
          ? accountLoadError.message
          : 'Unable to verify your account.',
      );
    }
  }, [router]);

  const loadProducts = useCallback(async () => {
    try {
      setProducts(await getMarketplaceProducts());
      setError(null);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to load Marketplace products.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadProducts);
  }, [loadProducts]);

  useEffect(() => {
    void Promise.resolve().then(loadAccount);
  }, [loadAccount]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    setAccountError(null);
    try {
      await clearAuthSession();
      setSessionToken(null);
      setAccountState('guest');
    } catch (signOutError) {
      setAccountError(
        signOutError instanceof Error ? signOutError.message : 'Unable to sign out.',
      );
    } finally {
      setIsSigningOut(false);
    }
  };

  const handlePlaceOrder = async (product: MarketplaceProduct) => {
    if (accountState !== 'user' || !sessionToken) {
      router.push('/');
      return;
    }

    const quantityKg = Number(orderQuantities[product.productCode]);
    if (!Number.isFinite(quantityKg) || quantityKg <= 0) {
      setOrderError('Enter an order quantity greater than zero.');
      return;
    }
    if (quantityKg > product.quantityKg) {
      setOrderError(
        `Only ${product.quantityKg.toLocaleString(undefined, { maximumFractionDigits: 3 })} kg is currently listed.`,
      );
      return;
    }

    setSubmittingProductCode(product.productCode);
    setOrderError(null);
    setSubmittedOrder(null);
    try {
      const order = await createMarketplaceOrder(
        sessionToken,
        product.productCode,
        quantityKg,
      );
      setSubmittedOrder(order);
      setOrderQuantities((current) => ({ ...current, [product.productCode]: '' }));
    } catch (orderSubmitError) {
      setOrderError(
        orderSubmitError instanceof Error
          ? orderSubmitError.message
          : 'Unable to submit the order request.',
      );
    } finally {
      setSubmittingProductCode(null);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <View style={styles.brand}>
            <MaterialDesignIcons color={colors.green} name="storefront-outline" size={23} />
            <Text style={styles.brandText}>GOCOFA MARKETPLACE</Text>
          </View>
          {accountState === 'guest' ? (
            <Link asChild href="/">
              <Pressable accessibilityRole="link" style={styles.headerAction}>
                <Text style={styles.headerActionText}>Sign in</Text>
              </Pressable>
            </Link>
          ) : accountState === 'user' ? (
            <Pressable
              accessibilityRole="button"
              disabled={isSigningOut}
              onPress={() => void handleSignOut()}
              style={styles.headerAction}>
              <Text style={styles.headerActionText}>
                {isSigningOut ? 'Signing out…' : 'Sign out'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.intro}>
          <Text style={styles.title}>Sierra Leone Cocoa</Text>
          <Text style={styles.subtitle}>
            Verified cocoa listings from our farming communities.
          </Text>
        </View>

        {accountError && (
          <View accessibilityLiveRegion="polite" style={styles.statePanel}>
            <Text style={styles.errorText}>{accountError}</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadAccount()}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {submittedOrder && (
          <View accessibilityLiveRegion="polite" style={styles.orderSuccess}>
            <Text style={styles.orderSuccessTitle}>
              Order request {submittedOrder.orderNumber} submitted
            </Text>
            <Text style={styles.orderSuccessText}>
              Staff will confirm availability. This request does not reserve stock and no payment was taken.
            </Text>
          </View>
        )}

        {orderError && (
          <View accessibilityLiveRegion="polite" style={styles.orderError}>
            <Text style={styles.errorText}>{orderError}</Text>
          </View>
        )}

        {accountState === 'checking' && !accountError ? (
          <View style={styles.statePanel}>
            <ActivityIndicator color={colors.blue} size="large" />
            <Text style={styles.stateText}>Checking account access…</Text>
          </View>
        ) : isLoading ? (
          <View style={styles.statePanel}>
            <ActivityIndicator color={colors.blue} size="large" />
            <Text style={styles.stateText}>Loading available cocoa…</Text>
          </View>
        ) : error ? (
          <View accessibilityLiveRegion="polite" style={styles.statePanel}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setIsLoading(true);
                setError(null);
                void loadProducts();
              }}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : products.length === 0 ? (
          <View style={styles.statePanel}>
            <MaterialDesignIcons color={colors.muted} name="basket-outline" size={30} />
            <Text style={styles.emptyTitle}>No cocoa is available right now</Text>
            <Text style={styles.stateText}>Approved available products will appear here.</Text>
          </View>
        ) : (
          <View style={styles.productGrid}>
            {products.map((product) => (
              <View key={product.productCode} style={styles.productCard}>
                <Image
                  accessibilityLabel={`${product.name} cocoa`}
                  source={{ uri: product.photo.secureUrl }}
                  style={styles.productPhoto}
                />
                <View style={styles.productCopy}>
                  <View style={styles.cardHeading}>
                    <Text numberOfLines={2} style={styles.productName}>{product.name}</Text>
                    <View style={styles.availableBadge}>
                      <Text style={styles.availableLabel}>Available</Text>
                    </View>
                  </View>
                  <Text style={styles.productCode}>{product.productCode}</Text>
                  <Text style={styles.price}>{formatAmount(product.pricePerKg)} / kg</Text>
                  <Text style={styles.quantity}>
                    {product.quantityKg.toLocaleString(undefined, { maximumFractionDigits: 3 })} kg available
                  </Text>
                  <View style={styles.originPanel}>
                    <Text style={styles.originTitle}>Origin</Text>
                    <Text style={styles.originText}>
                      District: {product.originDistrict ?? 'Not recorded'}
                    </Text>
                    <Text style={styles.originText}>
                      Chiefdom: {product.originChiefdom ?? 'Not recorded'}
                    </Text>
                    <Text style={styles.originText}>
                      Community: {product.originCommunity ?? 'Not recorded'}
                    </Text>
                  </View>
                  {accountState === 'user' ? (
                    <View style={styles.orderPanel}>
                      <TextInput
                        accessibilityLabel={`Order quantity in kilograms for ${product.name}`}
                        keyboardType="decimal-pad"
                        onChangeText={(value) => {
                          setOrderQuantities((current) => ({
                            ...current,
                            [product.productCode]: value,
                          }));
                          setOrderError(null);
                        }}
                        placeholder="Quantity (kg)"
                        placeholderTextColor={colors.muted}
                        style={styles.quantityInput}
                        value={orderQuantities[product.productCode] ?? ''}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={submittingProductCode !== null}
                        onPress={() => void handlePlaceOrder(product)}
                        style={[
                          styles.orderButton,
                          submittingProductCode !== null && styles.disabledButton,
                        ]}>
                        <Text style={styles.orderButtonText}>
                          {submittingProductCode === product.productCode
                            ? 'Submitting…'
                            : 'Place order request'}
                        </Text>
                      </Pressable>
                    </View>
                  ) : accountState === 'guest' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push('/')}
                      style={styles.orderButton}>
                      <Text style={styles.orderButtonText}>Sign in to order</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, width: '100%', maxWidth: 1000, alignSelf: 'center', padding: 18, gap: 20 },
  topBar: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brandText: { color: colors.green, fontSize: 13, fontWeight: '900', letterSpacing: 0.8 },
  headerAction: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 9, backgroundColor: colors.white },
  headerActionText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  intro: { gap: 5, paddingVertical: 7 },
  title: { color: colors.dark, fontSize: 26, fontWeight: '900' },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  statePanel: {
    minHeight: 190,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  stateText: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  errorText: { color: colors.red, fontSize: 13, textAlign: 'center' },
  retryText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
  orderSuccess: { gap: 5, padding: 13, borderRadius: 12, backgroundColor: colors.paleGreen },
  orderSuccessTitle: { color: colors.green, fontSize: 13, fontWeight: '800' },
  orderSuccessText: { color: colors.dark, fontSize: 12, lineHeight: 18 },
  orderError: { padding: 12, borderRadius: 12, backgroundColor: '#FDEDEC' },
  emptyTitle: { color: colors.dark, fontSize: 15, fontWeight: '700' },
  productGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 13 },
  productCard: {
    width: '47%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  productPhoto: { width: '100%', height: 140, backgroundColor: '#EEF3FB' },
  productCopy: { gap: 7, padding: 10 },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  productName: { flex: 1, color: colors.dark, fontSize: 14, fontWeight: '800' },
  availableBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.paleGreen },
  availableLabel: { color: colors.green, fontSize: 10, fontWeight: '800' },
  productCode: { color: colors.muted, fontSize: 11 },
  price: { color: colors.blue, fontSize: 14, fontWeight: '800' },
  quantity: { color: colors.dark, fontSize: 11, fontWeight: '600' },
  originPanel: { gap: 3, marginTop: 3, padding: 8, borderRadius: 10, backgroundColor: '#F2F5FA' },
  originTitle: { color: colors.dark, fontSize: 12, fontWeight: '800' },
  originText: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  orderPanel: { gap: 7, marginTop: 2 },
  quantityInput: {
    minHeight: 40,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    backgroundColor: colors.white,
    color: colors.dark,
    fontSize: 13,
  },
  orderButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 9,
    backgroundColor: colors.blue,
  },
  orderButtonText: { color: colors.white, fontSize: 11, fontWeight: '800', textAlign: 'center' },
  disabledButton: { opacity: 0.55 },
});
