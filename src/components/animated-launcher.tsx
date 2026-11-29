import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';

const logo = require('../../assets/images/GOCOFA.png');

export function AnimatedLauncher() {
  const { width } = useWindowDimensions();
  const [visible, setVisible] = useState(true);
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(0.88)).current;

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.spring(scale, {
        toValue: 1,
        stiffness: 150,
        damping: 16,
        mass: 0.8,
        useNativeDriver: true,
      }),
      Animated.delay(700),
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 450,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1.04,
          duration: 450,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        setVisible(false);
      }
    });

    return () => animation.stop();
  }, [opacity, scale]);

  if (!visible) {
    return null;
  }

  const logoWidth = Math.min(width * 0.82, 360);

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.overlay, { opacity }]}
    >
      <Animated.Image
        accessible
        accessibilityLabel="Gocofa"
        resizeMode="contain"
        source={logo}
        style={[
          styles.logo,
          {
            width: logoWidth,
            height: logoWidth / 2,
            transform: [{ scale }],
          },
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    elevation: 1,
    zIndex: 1,
  },
  logo: {
    maxWidth: '100%',
  },
});
