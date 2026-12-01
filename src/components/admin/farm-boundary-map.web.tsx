import { StyleSheet, Text, View } from 'react-native';

import type { FarmBoundaryMapProps } from './farm-boundary-map.types';

export function FarmBoundaryMap({ points, editable }: FarmBoundaryMapProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Map preview is available in the mobile app</Text>
      <Text style={styles.description}>
        {editable
          ? 'On web, use Capture GPS point while walking the farm boundary. The mobile app also supports placing points directly on the map.'
          : `${points.length} GPS boundary points recorded.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 20,
    borderRadius: 16,
    backgroundColor: '#EEF3FB',
  },
  title: {
    color: '#17243A',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  description: {
    color: '#68758A',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
