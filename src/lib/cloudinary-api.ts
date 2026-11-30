import type { ImagePickerAsset } from 'expo-image-picker';

import { AuthApiError } from './auth-api';

export type CloudinaryImage = {
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  format: string;
};

type CloudinarySignature = {
  apiKey: string;
  cloudName: string;
  folder: string;
  signature: string;
  timestamp: number;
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

async function getUploadSignature(token: string): Promise<CloudinarySignature> {
  const apiUrl = getApiUrl();
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/media/signature`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error(`Cannot reach the Gocofa API at ${apiUrl}. Check that the server is running.`);
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : 'Unable to authorize this image upload.';
    throw new AuthApiError(message, response.status);
  }
  if (
    !isRecord(payload) ||
    typeof payload.apiKey !== 'string' ||
    typeof payload.cloudName !== 'string' ||
    typeof payload.folder !== 'string' ||
    typeof payload.signature !== 'string' ||
    typeof payload.timestamp !== 'number' ||
    !Number.isSafeInteger(payload.timestamp)
  ) {
    throw new Error('The server returned an invalid Cloudinary upload signature.');
  }

  return {
    apiKey: payload.apiKey,
    cloudName: payload.cloudName,
    folder: payload.folder,
    signature: payload.signature,
    timestamp: payload.timestamp,
  };
}

export async function uploadImage(
  token: string,
  asset: ImagePickerAsset,
): Promise<CloudinaryImage> {
  const signature = await getUploadSignature(token);
  const mimeType = asset.mimeType ?? 'image/jpeg';
  const name = asset.fileName ?? `gocofa-${Date.now()}.${mimeType.split('/')[1] ?? 'jpg'}`;
  const formData = new FormData() as ReactNativeFormData;

  if (asset.file) {
    formData.append('file', asset.file);
  } else {
    formData.append('file', { uri: asset.uri, name, type: mimeType });
  }
  formData.append('api_key', signature.apiKey);
  formData.append('folder', signature.folder);
  formData.append('timestamp', String(signature.timestamp));
  formData.append('signature', signature.signature);

  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload`,
      { method: 'POST', body: formData },
    );
  } catch {
    throw new Error('Cannot reach Cloudinary. Check your internet connection and try again.');
  }

  const payload: unknown = await response.json();
  if (!response.ok) {
    const message =
      isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string'
        ? payload.error.message
        : 'Cloudinary could not upload this image.';
    throw new Error(message);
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
