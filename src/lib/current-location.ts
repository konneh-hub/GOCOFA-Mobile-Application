import { Platform } from 'react-native';
import * as Location from 'expo-location';

export type CurrentLocationFix = {
  latitude: number;
  longitude: number;
  capturedAt: string;
};

export async function captureCurrentLocation(): Promise<CurrentLocationFix> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new Error(
      permission.canAskAgain
        ? 'Allow location access to capture a current GPS location.'
        : 'Location access is blocked. Enable it for Gocofa in your device Settings, then retry.',
    );
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new Error('Location Services are turned off. Enable them in device Settings, then retry.');
  }

  let position: Location.LocationObject;
  try {
    position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: true,
    });
  } catch (positionError) {
    const reason = positionError instanceof Error ? positionError.message : '';
    const platformHint = Platform.OS === 'ios'
      ? 'On iOS Simulator, choose Device > Location and select a location other than None.'
      : Platform.OS === 'android'
        ? 'Make sure Location and Location Accuracy are enabled.'
        : 'Allow location access in your browser.';
    throw new Error(
      `Could not get a GPS fix${reason ? ` (${reason})` : ''}. ${platformHint} On a device, move outdoors and retry.`,
    );
  }

  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    capturedAt: new Date(position.timestamp).toISOString(),
  };
}
