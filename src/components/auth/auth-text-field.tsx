import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { KeyboardTypeOptions, TextInputProps } from 'react-native';

type AuthTextFieldProps = {
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoComplete?: TextInputProps['autoComplete'];
  keyboardType?: KeyboardTypeOptions;
  label: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  prefix?: string;
  secureTextEntry?: boolean;
  value: string;
};

export function AuthTextField({
  autoCapitalize = 'none',
  autoComplete,
  keyboardType = 'default',
  label,
  onChangeText,
  placeholder,
  prefix,
  secureTextEntry = false,
  value,
}: AuthTextFieldProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputContainer}>
        {prefix && <Text style={styles.prefix}>{prefix}</Text>}
        <TextInput
          accessibilityLabel={label}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          keyboardType={keyboardType}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor="#8B96A8"
          secureTextEntry={secureTextEntry}
          style={styles.input}
          value={value}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  label: {
    color: '#202B3D',
    fontSize: 14,
    fontWeight: '600',
  },
  inputContainer: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#DCE3EF',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
  },
  prefix: {
    marginRight: 12,
    paddingRight: 12,
    borderRightWidth: 1,
    borderRightColor: '#DCE3EF',
    color: '#17243A',
    fontSize: 16,
    fontWeight: '600',
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    color: '#17243A',
    fontSize: 16,
  },
});
