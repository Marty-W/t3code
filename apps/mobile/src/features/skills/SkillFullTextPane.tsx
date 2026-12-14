import {
  splitSkillFrontmatterRaw,
  utf8ByteLength,
} from "@t3tools/client-runtime/skills/frontmatter";
import { formatSkillBytes } from "@t3tools/client-runtime/skills/list-state";
import {
  buildSkillTextDiff,
  composeSkillFileDraft,
  normalizeSkillLineEndings,
  skillFulltextNoteId,
  type SkillReviewQueueState,
} from "@t3tools/client-runtime/skills/tweak";
import { setSkillFulltextDraft } from "@t3tools/client-runtime/skills/tweak-store";
import { fileBasename } from "@t3tools/shared/path";
import { useGT } from "gt-react-native";
import { TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appAtomRegistry } from "../../state/atom-registry";

export function SkillFullTextPane(props: {
  readonly queueKey: string;
  readonly queue: SkillReviewQueueState;
  readonly skillMdPath: string;
  readonly activeFilePath: string;
  readonly originalContents: string;
  readonly truncated: boolean;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { queueKey, queue, skillMdPath, activeFilePath, originalContents, truncated } = props;
  const originalNormalized = normalizeSkillLineEndings(originalContents);
  const value = composeSkillFileDraft({
    contents: originalContents,
    filePath: activeFilePath,
    notes: queue.notes,
  });
  const changed = value !== originalNormalized;
  const originalBytes = utf8ByteLength(originalNormalized);
  const draftBytes = utf8ByteLength(value);
  const byteDelta = draftBytes - originalBytes;
  const signedDelta = `${byteDelta > 0 ? "+" : ""}${byteDelta} B`;

  function handleChange(nextText: string) {
    const diff = buildSkillTextDiff(activeFilePath, originalContents, nextText);
    const frontmatterChanged =
      activeFilePath === skillMdPath &&
      splitSkillFrontmatterRaw(normalizeSkillLineEndings(nextText)).rawFrontmatter !==
        splitSkillFrontmatterRaw(originalNormalized).rawFrontmatter;
    setSkillFulltextDraft(
      appAtomRegistry,
      queueKey,
      activeFilePath,
      diff
        ? {
            id: skillFulltextNoteId(activeFilePath),
            source: "fulltext-edit",
            file: activeFilePath,
            editedText: nextText,
            note: diff,
          }
        : null,
      frontmatterChanged,
    );
  }

  return (
    <NativeScrollView
      className="flex-1"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 16 + insets.bottom }}
    >
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="font-mono text-xs font-t3-medium text-foreground">
            {fileBasename(activeFilePath)}
          </Text>
          <Text textRole="caption" className="text-foreground-muted">
            {changed
              ? `${formatSkillBytes(draftBytes)} (${signedDelta})`
              : formatSkillBytes(originalBytes)}
          </Text>
        </View>
        {changed ? (
          <Chip
            label={gt`Reset`}
            onPress={() =>
              setSkillFulltextDraft(appAtomRegistry, queueKey, activeFilePath, null, false)
            }
          />
        ) : null}
      </View>
      <TextInput
        multiline
        scrollEnabled={false}
        editable={!truncated}
        textAlignVertical="top"
        value={value}
        onChangeText={handleChange}
        accessibilityLabel={gt`Full text`}
        placeholder={gt`Full text`}
        className="min-h-80 rounded-2xl bg-grouped-card p-4 font-mono text-sm leading-5 text-foreground placeholder:text-foreground-muted"
      />
    </NativeScrollView>
  );
}
