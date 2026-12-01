import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Link } from 'expo-router';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getMarketplaceProducts } from '@/lib/product-api';
import type { MarketplaceProduct } from '@/lib/product-api';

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
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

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

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <View style={styles.brand}>
            <MaterialDesignIcons color={colors.green} name="storefront-outline" size={23} />
            <Text style={styles.brandText}>GOCOFA MARKETPLACE</Text>
          </View>
          <Link asChild href="/">
            <Pressable accessibilityRole="link" style={styles.signInLink}>
              <Text style={styles.signInText}>Sign in</Text>
            </Pressable>
          </Link>
        </View>

        <View style={styles.intro}>
          <Text style={styles.title}>Sierra Leone Cocoa</Text>
          <Text style={styles.subtitle}>
            Verified cocoa listings from our farming communities.
          </Text>
        </View>

        {isLoading ? (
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
  signInLink: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 9, backgroundColor: colors.white },
  signInText: { color: colors.blue, fontSize: 13, fontWeight: '700' },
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
  emptyTitle: { color: colors.dark, fontSize: 15, fontWeight: '700' },
  productGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 13 },
  productCard: {
    width: '100%',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  productPhoto: { width: '100%', height: 210, backgroundColor: '#EEF3FB' },
  productCopy: { gap: 7, padding: 13 },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  productName: { flex: 1, color: colors.dark, fontSize: 17, fontWeight: '800' },
  availableBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.paleGreen },
  availableLabel: { color: colors.green, fontSize: 10, fontWeight: '800' },
  productCode: { color: colors.muted, fontSize: 11 },
  price: { color: colors.blue, fontSize: 17, fontWeight: '800' },
  quantity: { color: colors.dark, fontSize: 13, fontWeight: '600' },
  originPanel: { gap: 3, marginTop: 3, padding: 10, borderRadius: 10, backgroundColor: '#F2F5FA' },
  originTitle: { color: colors.dark, fontSize: 12, fontWeight: '800' },
  originText: { color: colors.muted, fontSize: 11, lineHeight: 16 },
});
