import {
  SKILL_OVERVIEW_HEADING,
  type SkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak";
import {
  clearSkillReviewQueue,
  removeSkillReviewNote,
  setSkillTriggerDraft,
} from "@t3tools/client-runtime/skills/tweak-store";
import type { SkillQueuedNote } from "@t3tools/client-runtime/skills/types";
import { part, plural, useGT } from "gt-react-native";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { IconButton } from "../../components/ui/IconButton";
import { Sheet } from "../../components/ui/Sheet";
import { appAtomRegistry } from "../../state/atom-registry";

export function SkillReviewFooter(props: {
  readonly queueKey: string;
  readonly notes: readonly SkillQueuedNote[];
  readonly triggerDraft: SkillTriggerDraft | null;
  readonly onIterate: () => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const { queueKey, notes, triggerDraft } = props;
  const count = notes.length;
  const label = gt`${plural(
    { count },
    {
      one: part`${{ count }} tweak ready`,
      other: part`${{ count }} tweaks ready`,
    },
  )}`;

  return (
    <View
      className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-4 pt-2"
      style={{ paddingBottom: Math.max(8, insets.bottom) }}
    >
      <Chip label={label} onPress={() => setOpen(true)} />
      <Button
        size="compact"
        tone="primary"
        label={gt`Iterate in T3`}
        onPress={props.onIterate}
        disabled={props.disabled}
      />
      {open ? (
        <Sheet title={label} onClose={() => setOpen(false)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 16 + insets.bottom }}
          >
            {notes.map((item) => {
              const trigger = item.source === "trigger-edit";
              return (
                <View
                  key={item.id}
                  className="flex-row items-center rounded-2xl bg-grouped-card py-3 pl-4 pr-1"
                >
                  <View className="min-w-0 flex-1 gap-1">
                    <Text
                      textRole="caption"
                      numberOfLines={1}
                      ellipsizeMode="middle"
                      className="text-foreground-muted"
                    >
                      {item.file}
                    </Text>
                    {trigger && triggerDraft ? (
                      <>
                        <Text className="font-t3-medium text-foreground">
                          {triggerDraft.invoke === "auto" ? gt`Auto` : gt`Typed`}
                        </Text>
                        <Text className="text-foreground">
                          {triggerDraft.description || gt`No description`}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text numberOfLines={3} className="font-t3-medium text-foreground">
                          {item.source === "fulltext-edit"
                            ? gt`Full text`
                            : item.id.endsWith(":overview") &&
                                item.heading === SKILL_OVERVIEW_HEADING
                              ? gt`Overview`
                              : (item.heading ?? item.quote)}
                        </Text>
                        <Text
                          numberOfLines={item.editedText !== undefined ? 6 : undefined}
                          className={
                            item.editedText !== undefined
                              ? "font-mono text-xs text-foreground-muted"
                              : "text-foreground"
                          }
                        >
                          {item.note}
                        </Text>
                      </>
                    )}
                  </View>
                  <IconButton
                    icon="trash"
                    accessibilityLabel={gt`Remove`}
                    onPress={() =>
                      trigger
                        ? setSkillTriggerDraft(appAtomRegistry, queueKey, null)
                        : removeSkillReviewNote(appAtomRegistry, queueKey, item.id)
                    }
                  />
                </View>
              );
            })}
            <Button
              fullWidth
              label={gt`Clear all`}
              onPress={() => clearSkillReviewQueue(appAtomRegistry, queueKey)}
            />
          </ScrollView>
        </Sheet>
      ) : null}
    </View>
  );
}
