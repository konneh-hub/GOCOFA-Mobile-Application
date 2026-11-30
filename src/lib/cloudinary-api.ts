import type { ImagePickerAsset } from 'expo-image-picker';

import { AuthApiError } from './auth-api';

export type CloudinaryImage = {
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  format: string;
};

type ReactNativeFilePart = {
  uri: string;
  name: string;
  type: string;
};

type ReactNativeFormData = FormData & {
  append(name: string, value: ReactNativeFilePart): void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getApiUrl() {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!apiUrl) {
    throw new Error('Set EXPO_PUBLIC_API_URL in the app environment.');
  }
  return apiUrl;
}

export async function uploadImage(
  token: string,
  asset: ImagePickerAsset,
): Promise<CloudinaryImage> {
  const apiUrl = getApiUrl();
  const mimeType = asset.mimeType ?? 'image/jpeg';
  const name = asset.fileName ?? `gocofa-${Date.now()}.${mimeType.split('/')[1] ?? 'jpg'}`;
  const formData = new FormData() as ReactNativeFormData;

  if (asset.file) {
    formData.append('file', asset.file);
  } else {
    formData.append('file', { uri: asset.uri, name, type: mimeType });
  }
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/media/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Cannot reach the Gocofa API at ${apiUrl}.${reason ? ` ${reason}` : ' Unknown network error.'}`,
    );
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : 'The image upload could not be completed.';
    throw new AuthApiError(message, response.status);
  }
  if (
    !isRecord(payload) ||
    typeof payload.public_id !== 'string' ||
    typeof payload.secure_url !== 'string' ||
    typeof payload.width !== 'number' ||
    typeof payload.height !== 'number' ||
    typeof payload.format !== 'string'
  ) {
    throw new Error('Cloudinary returned an invalid image response.');
  }

  return {
    publicId: payload.public_id,
    secureUrl: payload.secure_url,
    width: payload.width,
    height: payload.height,
    format: payload.format,
  };
}
