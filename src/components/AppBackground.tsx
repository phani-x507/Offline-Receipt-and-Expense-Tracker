import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { colors, gradients } from '@/theme';

/**
 * Deep obsidian canvas with soft ambient purple/blue glows, matching the
 * reference design. Render inside a `flex: 1` container, before content.
 */
export function AppBackground() {
  return (
    <>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={[...gradients.glowPurple]}
        style={[styles.glow, styles.glowTopRight]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={[...gradients.glowBlue]}
        style={[styles.glow, styles.glowBottomLeft]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  glow: {
    position: 'absolute',
    width: 420,
    height: 420,
    borderRadius: 999,
  },
  glowTopRight: {
    top: -140,
    right: -120,
  },
  glowBottomLeft: {
    bottom: -180,
    left: -160,
  },
});
