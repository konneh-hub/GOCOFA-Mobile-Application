import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { MaterialDesignIcons } from '@react-native-vector-icons/material-design-icons';

import type { CloudinaryImage } from '@/lib/cloudinary-api';
import { uploadImage } from '@/lib/cloudinary-api';

const colors = {
  blue: '#123C91',
  dark: '#17243A',
  muted: '#68758A',
  border: '#D9E1ED',
  background: '#F6F8FC',
  white: '#FFFFFF',
  red: '#B42318',
};

type CloudinaryImageUploaderProps = {
  token: string;
  imageUrl?: string | null;
  label?: string;
  onUploaded: (image: CloudinaryImage) => void | Promise<void>;
};

export function CloudinaryImageUploader({
  token,
  imageUrl,
  label = 'Choose an image',
  onUploaded,
}: CloudinaryImageUploaderProps) {
  const [previewUri, setPreviewUri] = useState(imageUrl ?? null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPreviewUri(imageUrl ?? null);
  }, [imageUrl]);

  const selectAndUpload = async () => {
    setError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError(
          permission.canAskAgain
            ? 'Photo library access is needed to choose an image.'
            : 'Allow photo library access in Settings to choose an image.',
        );
        return;
      }

      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.82,
        allowsEditing: false,
      });
      if (selection.canceled) return;

      const asset = selection.assets[0];
      if (!asset || (asset.mimeType && !asset.mimeType.startsWith('image/'))) {
        throw new Error('Choose a supported image file.');
      }

      setPreviewUri(asset.uri);
      setIsUploading(true);
      const uploadedImage = await uploadImage(token, asset);
      await onUploaded(uploadedImage);
      setPreviewUri(uploadedImage.secureUrl);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Unable to upload this image.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.preview}>
        {previewUri ? (
          <Image accessibilityLabel="Selected image preview" source={{ uri: previewUri }} style={styles.image} />
        ) : (
          <View style={styles.emptyPreview}>
            <MaterialDesignIcons color={colors.muted} name="image-outline" size={30} />
            <Text style={styles.emptyLabel}>No image selected</Text>
          </View>
        )}
        {isUploading && (
          <View style={styles.uploadOverlay}>
            <ActivityIndicator color={colors.white} />
            <Text style={styles.uploadLabel}>Uploading…</Text>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={isUploading}
        onPress={() => void selectAndUpload()}
        style={[styles.button, isUploading && styles.buttonDisabled]}>
        <MaterialDesignIcons
          color={colors.white}
          name={isUploading ? 'loading' : 'cloud-upload-outline'}
          size={19}
        />
        <Text style={styles.buttonLabel}>{isUploading ? 'Uploading…' : label}</Text>
      </Pressable>

      {error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
    width: '100%',
  },
  preview: {
    width: '100%',
    minHeight: 180,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  image: {
    width: '100%',
    height: 220,
    resizeMode: 'cover',
  },
  emptyPreview: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyLabel: {
    color: colors.muted,
    fontSize: 13,
  },
  uploadOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(23, 36, 58, 0.58)',
  },
  uploadLabel: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  button: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 13,
    backgroundColor: colors.blue,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  buttonLabel: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  error: {
    color: colors.red,
    fontSize: 13,
    lineHeight: 18,
  },
});
