import MapView, { Marker, Polygon } from 'react-native-maps';

import type { FarmBoundaryMapProps } from './farm-boundary-map.types';

export function FarmBoundaryMap({
  points,
  editable,
  center,
  onAddPoint,
}: FarmBoundaryMapProps) {
  const firstPoint = points[0] ?? center;
  return (
    <MapView
      key={center ? `${center.latitude}:${center.longitude}` : 'farm-boundary'}
      initialRegion={{
        latitude: center?.latitude ?? firstPoint?.latitude ?? 8.4657,
        longitude: center?.longitude ?? firstPoint?.longitude ?? -13.2317,
        latitudeDelta: 0.06,
        longitudeDelta: 0.06,
      }}
      onPress={editable ? (event) => onAddPoint(event.nativeEvent.coordinate) : undefined}
      style={{ height: 280, width: '100%' }}>
      {points.length >= 3 && (
        <Polygon
          coordinates={points}
          fillColor="rgba(18, 60, 145, 0.22)"
          strokeColor="#123C91"
          strokeWidth={3}
        />
      )}
      {points.map((point, index) => (
        <Marker
          coordinate={point}
          key={`${point.latitude}:${point.longitude}:${index}`}
          pinColor="#123C91"
          title={`Boundary point ${index + 1}`}
        />
      ))}
    </MapView>
  );
}
