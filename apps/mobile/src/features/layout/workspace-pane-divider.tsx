import { useGT } from "gt-react-native";
import { useEffectEvent, useState } from "react";
import { Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import { cn } from "../../lib/cn";

const ACCESSIBILITY_RESIZE_STEP = 24;

interface WorkspacePaneDividerProps {
  readonly variant?: "line" | "handle";
  readonly onReset?: () => void;
  readonly accessibilityLabel: string;
  readonly currentWidth: number;
  readonly resizeDirection: 1 | -1;
  readonly onResizeStart?: () => void;
  readonly onResizeBy: (delta: number) => void;
  readonly onResizeEnd?: () => void;
}

export function WorkspacePaneDivider(props: WorkspacePaneDividerProps) {
  const gt = useGT();
  const [dragging, setDragging] = useState(false);
  const handleResizeStart = useEffectEvent(() => {
    setDragging(true);
    props.onResizeStart?.();
  });
  const handleResize = useEffectEvent((translationX: number) => {
    props.onResizeBy(translationX * props.resizeDirection);
  });
  const handleResizeEnd = useEffectEvent(() => {
    setDragging(false);
    props.onResizeEnd?.();
  });
  const handleReset = useEffectEvent(() => props.onReset?.());
  const [resizeGesture] = useState(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-24, 24])
      .onStart(() => {
        runOnJS(handleResizeStart)();
      })
      .onUpdate((event) => {
        runOnJS(handleResize)(event.translationX);
      })
      .onEnd(() => {
        runOnJS(handleResizeEnd)();
      });
    if (!props.onReset) return pan;
    const reset = Gesture.Tap()
      .numberOfTaps(2)
      .onEnd((_, success) => {
        if (success) runOnJS(handleReset)();
      });
    return Gesture.Race(pan, reset);
  });

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "activate") {
      props.onReset?.();
      return;
    }
    props.onResizeStart?.();
    if (event.nativeEvent.actionName === "increment") {
      props.onResizeBy(ACCESSIBILITY_RESIZE_STEP);
    } else if (event.nativeEvent.actionName === "decrement") {
      props.onResizeBy(-ACCESSIBILITY_RESIZE_STEP);
    }
    props.onResizeEnd?.();
  };

  return (
    <GestureDetector gesture={resizeGesture}>
      <Pressable
        className={cn(
          "relative z-[100] -mx-[22px] w-[44px] justify-center",
          props.variant === "handle" ? "h-[96px] self-center" : "self-stretch",
        )}
        accessibilityActions={[
          { name: "increment", label: gt`Make pane wider` },
          { name: "decrement", label: gt`Make pane narrower` },
          ...(props.onReset ? [{ name: "activate", label: gt`Reset` }] : []),
        ]}
        accessibilityLabel={props.accessibilityLabel}
        accessibilityRole="adjustable"
        accessibilityValue={{
          now: Math.round(props.currentWidth),
          text: gt`${{ width: Math.round(props.currentWidth) }} points wide`,
        }}
        onAccessibilityAction={handleAccessibilityAction}
      >
        {props.variant === "handle" ? (
          <View
            className={cn(
              "h-[56px] self-center rounded-full",
              dragging ? "w-[6px] bg-primary" : "w-[4px] bg-foreground-muted/30",
            )}
          />
        ) : (
          <View
            className={cn(
              "h-full self-center bg-border opacity-70",
              dragging ? "w-0.5 bg-primary opacity-100" : "w-px",
              Platform.OS === "android" && !dragging && "opacity-0",
            )}
            style={[styles.line, dragging && styles.activeLine]}
          />
        )}
      </Pressable>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  line: {
    alignSelf: "center",
    height: "100%",
    width: StyleSheet.hairlineWidth,
  },
  activeLine: {
    width: 2,
  },
});
