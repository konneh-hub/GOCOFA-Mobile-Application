export function getApiBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!configuredUrl) {
    throw new Error('Set EXPO_PUBLIC_API_URL in the app environment.');
  }
  return configuredUrl.replace(/\/api$/i, '');
}
