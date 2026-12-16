import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

type EnterSide = 'left' | 'right';

/**
 * Shared horizontal offset for the swipeable tab pages (Dashboard <-> Expenses).
 * Keeping one value means the outgoing page slides off, the incoming page is
 * placed at the opposite edge and then slides in — with no flash of unstyled
 * content in between.
 */
const pageX = new Animated.Value(0);
let pendingEnterSide: EnterSide | null = null;

interface SwipeTabViewProps {
  children: ReactNode;
  /** Route to focus when swiping left (prev/next tab to the right). */
  swipeLeftTo?: Href;
  /** Route to focus when swiping right (prev tab to the left). */
  swipeRightTo?: Href;
}

/**
 * Wraps a tab screen with a WhatsApp-style horizontal swipe transition.
 * Vertical scrolling and taps keep working because the responder only claims
 * clearly horizontal drags.
 */
export function SwipeTabView({
  children,
  swipeLeftTo,
  swipeRightTo,
}: SwipeTabViewProps) {
  const router = useRouter();
  const { width } = useWindowDimensions();

  const cfgRef = useRef({ width, swipeLeftTo, swipeRightTo, router });
  cfgRef.current = { width, swipeLeftTo, swipeRightTo, router };

  // Slide the incoming page into place whenever this tab gains focus through a
  // swipe; plain tab-bar taps simply reset the offset.
  useFocusEffect(
    useCallback(() => {
      const enter = pendingEnterSide;
      pendingEnterSide = null;
      const w = cfgRef.current.width;
      pageX.stopAnimation();
      if (enter) {
        pageX.setValue(enter === 'right' ? w : -w);
        Animated.timing(pageX, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      } else {
        pageX.setValue(0);
      }
    }, []),
  );

  // Keep the shared offset parked at rest if the window size changes.
  useEffect(() => {
    pageX.stopAnimation();
    pageX.setValue(0);
  }, [width]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_evt, gesture) => {
          const cfg = cfgRef.current;
          const dx = gesture.dx;
          const dy = gesture.dy;
          if (Math.abs(dx) < 14) return false;
          if (Math.abs(dx) < Math.abs(dy) * 1.5) return false;
          if (dx < 0 && !cfg.swipeLeftTo) return false;
          if (dx > 0 && !cfg.swipeRightTo) return false;
          return true;
        },
        onPanResponderGrant: () => {
          pageX.stopAnimation();
        },
        onPanResponderMove: (_evt, gesture) => {
          const w = cfgRef.current.width;
          const softLimit = w * 0.55;
          let dx = gesture.dx;
          // Rubber-band past the soft limit so the page stays anchored.
          if (Math.abs(dx) > softLimit) {
            const extra = Math.abs(dx) - softLimit;
            dx = Math.sign(dx) * (softLimit + extra * 0.3);
          }
          pageX.setValue(dx);
        },
        onPanResponderRelease: (_evt, gesture) => {
          const cfg = cfgRef.current;
          const w = cfg.width;
          const threshold = w * 0.22;
          const fast = Math.abs(gesture.vx) > 0.45;
          const goLeft =
            gesture.dx < 0 &&
            cfg.swipeLeftTo &&
            (Math.abs(gesture.dx) > threshold ||
              (fast && gesture.vx < 0));
          const goRight =
            gesture.dx > 0 &&
            cfg.swipeRightTo &&
            (Math.abs(gesture.dx) > threshold ||
              (fast && gesture.vx > 0));

          if (goLeft && cfg.swipeLeftTo) {
            Animated.timing(pageX, {
              toValue: -w,
              duration: 140,
              easing: Easing.in(Easing.quad),
              useNativeDriver: true,
            }).start(({ finished }) => {
              if (!finished) return;
              pendingEnterSide = 'right';
              pageX.setValue(w);
              cfg.router.navigate(cfg.swipeLeftTo as Href);
            });
            return;
          }

          if (goRight && cfg.swipeRightTo) {
            Animated.timing(pageX, {
              toValue: w,
              duration: 140,
              easing: Easing.in(Easing.quad),
              useNativeDriver: true,
            }).start(({ finished }) => {
              if (!finished) return;
              pendingEnterSide = 'left';
              pageX.setValue(-w);
              cfg.router.navigate(cfg.swipeRightTo as Href);
            });
            return;
          }

          Animated.spring(pageX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 18,
            bounciness: 5,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(pageX, {
            toValue: 0,
            useNativeDriver: true,
            speed: 18,
            bounciness: 5,
          }).start();
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );

  return (
    <View style={styles.root} {...panResponder.panHandlers}>
      <Animated.View
        style={[styles.page, { transform: [{ translateX: pageX }] }]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  page: {
    flex: 1,
  },
});
