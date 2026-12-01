import type { ImagePickerAsset } from 'expo-image-picker';
import { fetch } from 'expo/fetch';
import { File } from 'expo-file-system';

import { AuthApiError } from './auth-api';

export type CloudinaryImage = {
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  format: string;
};

export type ImageUploadScope = 'farmer' | 'farm' | 'purchase' | 'product';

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
  scope: ImageUploadScope = 'farmer',
): Promise<CloudinaryImage> {
  const apiUrl = getApiUrl();
  const mimeType = asset.mimeType ?? 'image/jpeg';
  const name = asset.fileName ?? `gocofa-${Date.now()}.${mimeType.split('/')[1] ?? 'jpg'}`;
  const formData = new FormData();
  formData.append('file', asset.file ?? new File(asset.uri), name);
  let response: Response;
  try {
    const uploadPath = scope === 'farm'
      ? '/api/media/farms/upload'
      : scope === 'purchase'
        ? '/api/media/purchases/upload'
        : scope === 'product'
          ? '/api/media/products/upload'
          : '/api/media/upload';
    response = await fetch(`${apiUrl}${uploadPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `The image upload request to the Gocofa API at ${apiUrl} failed${reason ? `: ${reason}` : '.'}`,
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
