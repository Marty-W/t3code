import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { resolveMobileMarkdownMediaSource } from "../../lib/markdownMediaSource";
import { getBrowseDirectoryPath } from "@t3tools/client-runtime/state/projects";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { StackActions, useNavigation } from "@react-navigation/native";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LegendList } from "@legendapp/list/react-native";
import {
  LARGE_MARKDOWN_CHUNK_MAX_CHARS,
  splitMarkdown,
  withMarkdownDefinitions,
} from "@t3tools/shared/markdownChunks";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { RefreshControl } from "../../components/ui/RefreshControl";

import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { resolveNativeMarkdownTypography } from "../../lib/appearancePreferences";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import {
  ThreadMarkdownImage,
  ThreadMarkdownImageView,
  ThreadMarkdownImageUnavailable,
} from "../threads/ThreadMarkdownImage";
import { ThreadMarkdownVideo } from "../threads/ThreadMarkdownVideo";
import { markdownFileEmbedLabel, resolveMarkdownMediaPreview } from "../../lib/markdownMedia";
import {
  normalizeNativeMarkdownUrl,
  resolveMarkdownLinkPresentation,
} from "../../lib/markdownLinks";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { VideoPreviewModal, type VideoPreviewSource } from "../../components/ui/VideoPreviewModal";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { useMarkdownImageSource } from "../../native/useMarkdownImageSource";
import {
  buildFileCommentTarget,
  nextReviewSheetId,
  reviewCommentSelectionScope,
  setReviewCommentTarget,
} from "../review/reviewCommentSelection";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  SelectableMarkdownText,
  type MarkdownImageRenderer,
  type NativeMarkdownTextStyle,
} from "../../native/SelectableMarkdownText";
import {
  fileRoutePathSegments,
  resolveMarkdownFileLinkPath,
  resolveWorkspaceFilePath,
} from "./filePath";
import {
  computeMarkdownChunkStartLines,
  findMarkdownFileAnnotationMatches,
  type MarkdownFileAnnotationMatch,
} from "@t3tools/client-runtime/markdown-file-annotation";
import { ReviewSelectionActionBar } from "../review/ReviewSelectionActionBar";
import { nativeSourceRowId } from "./nativeSourceFileAdapter";
import { SourceFileSurface } from "./SourceFileSurface";

interface MarkdownPreviewStyles {
  readonly nativeTextStyle: NativeMarkdownTextStyle;
}

export function useMarkdownPreviewStyles(): MarkdownPreviewStyles {
  const { appearance, fontFamilies, monoFontFamily } = useAppearancePreferences();
  const nativeMarkdownTypography = resolveNativeMarkdownTypography(appearance.baseFontSize);
  const theme = useUniwindTheme();
  const body = theme["--color-md-body"];
  const strong = theme["--color-md-strong"];
  const link = theme["--color-md-link"];
  const blockquoteBorder = theme["--color-md-blockquote-border"];
  const codeBackground = theme["--color-md-code-bg"];
  const codeText = theme["--color-md-code-text"];
  const horizontalRule = theme["--color-md-hr"];
  const regularFontFamily = fontFamilies.regular;
  const boldFontFamily = fontFamilies.bold;

  return {
    nativeTextStyle: {
      color: body,
      strongColor: strong,
      mutedColor: body,
      linkColor: link,
      inlineCodeColor: codeText,
      codeColor: codeText,
      codeBackgroundColor: codeBackground,
      codeBlockBackgroundColor: codeBackground,
      fileTextColor: codeText,
      quoteMarkerColor: blockquoteBorder,
      dividerColor: horizontalRule,
      fontSize: nativeMarkdownTypography.fontSize,
      lineHeight: nativeMarkdownTypography.lineHeight,
      headingFontSizes: nativeMarkdownTypography.headingFontSizes,
      fontFamily: regularFontFamily,
      headingFontFamily: boldFontFamily,
      boldFontFamily,
      monoFontFamily,
    },
  };
}

export function FileMarkdownPreview(props: {
  readonly cwd: string;
  readonly captured?: boolean;
  readonly environmentId: EnvironmentId;
  readonly markdown: string;
  readonly relativePath: string;
  readonly threadId: ThreadId | null;
  readonly onRefresh?: () => Promise<void> | void;
  readonly onLinkPress?: (href: string) => boolean | void;
  readonly citeLabel?: string;
  readonly onCiteText?: (selectedText: string) => void;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const [sheetId] = useState(nextReviewSheetId);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [expandedFile, setExpandedFile] = useState<FilePreviewSource | null>(null);
  const [expandedVideo, setExpandedVideo] = useState<VideoPreviewSource | null>(null);
  const [passageSelection, setPassageSelection] = useState<{
    readonly markdown: string;
    readonly matches: ReadonlyArray<MarkdownFileAnnotationMatch>;
  } | null>(null);
  if (passageSelection !== null && passageSelection.markdown !== props.markdown) {
    setPassageSelection(null);
  }
  const passageChoices =
    passageSelection?.markdown === props.markdown ? passageSelection.matches : [];
  const handlePullToRefresh = async () => {
    if (!props.onRefresh) {
      return;
    }
    setIsPullRefreshing(true);
    // RefreshControl only needs the spinner cleared; the caller surfaces its own errors.
    await settlePromise(async () => props.onRefresh?.());
    setIsPullRefreshing(false);
  };
  const markdownDirectory = getBrowseDirectoryPath(
    resolveWorkspaceFilePath(props.cwd, props.relativePath),
  );
  const renderImage: MarkdownImageRenderer = (image) => {
    const media = resolveMobileMarkdownMediaSource(image.href, {
      threadId: props.threadId ?? undefined,
      workspaceRoot: markdownDirectory,
      imageEmbed: true,
    });
    const preview = resolveMarkdownMediaPreview(image.href, {
      environmentId: props.environmentId,
      threadId: props.threadId ?? undefined,
      workspaceRoot: markdownDirectory,
      captured: props.captured,
      imageEmbed: true,
    });
    const fileLink = resolveMarkdownLinkPresentation(image.href);
    if (
      (preview && preview.kind !== "image" && preview.kind !== "video") ||
      (!props.captured && fileLink.kind === "file" && fileLink.line !== undefined)
    ) {
      const name =
        preview?.source.name ?? (fileLink.kind === "file" ? fileLink.label : gt`Open file`);
      return (
        <Text
          accessibilityRole="link"
          accessibilityLabel={gt`Open ${{ name }}`}
          onPress={() => openMedia(image.href, true)}
          style={{ color: styles.nativeTextStyle.linkColor }}
        >
          {name}
        </Text>
      );
    }
    if (media?.access === "direct") {
      if (media.kind === "video") {
        return (
          <ThreadMarkdownVideo
            source={{
              type: "media",
              name: media.name,
              mimeType: media.mimeType,
              uri: normalizeNativeMarkdownUrl(media.uri),
              actionsSource: preview?.source.actionsSource,
            }}
            thumbnailVisible
          />
        );
      }
      return (
        <ThreadMarkdownImageView
          uri={normalizeNativeMarkdownUrl(media.uri)}
          sourceKey={media.uri}
          unavailable={false}
          alt={image.alt}
          format={media.mimeType === "image/svg+xml" ? "svg" : undefined}
          actionsSource={preview?.source.actionsSource}
          onPressPreview={setExpandedFile}
        />
      );
    }
    if (props.captured || media === null || media.access === "unavailable") {
      return <ThreadMarkdownImageUnavailable alt={image.alt} />;
    }
    if (media.kind === "video") {
      return preview?.kind === "video" ? (
        <ThreadMarkdownVideo source={preview.source} thumbnailVisible />
      ) : (
        <ThreadMarkdownImageUnavailable alt={image.alt} />
      );
    }
    return (
      <ThreadMarkdownImage
        environmentId={props.environmentId}
        resource={media.resource}
        alt={image.alt}
        srcFragment={media.srcFragment}
        actionsSource={preview?.source.actionsSource}
        onPressPreview={setExpandedFile}
      />
    );
  };
  const styles = useMarkdownPreviewStyles();
  const resolveImageSource = useMarkdownImageSource({
    environmentId: props.environmentId,
    threadId: props.threadId,
    workspaceRoot: markdownDirectory,
    captured: props.captured,
  });
  const openMedia = (href: string, imageEmbed = false) => {
    const media = resolveMarkdownMediaPreview(href, {
      environmentId: props.environmentId,
      threadId: props.threadId ?? undefined,
      workspaceRoot: markdownDirectory,
      captured: props.captured,
      imageEmbed,
    });
    if (!media || media.kind === "file") {
      const fileLink = resolveMarkdownLinkPresentation(href);
      if (props.captured || fileLink.kind !== "file") return false;
      const target = resolveMarkdownFileLinkPath(props.cwd, markdownDirectory, fileLink.path);
      if (target === null) return false;
      const params = {
        environmentId: String(props.environmentId),
        path: fileRoutePathSegments(target),
        ...(fileLink.line ? { line: String(fileLink.line) } : {}),
      };
      if (props.threadId) {
        navigation.navigate("ThreadFile", { ...params, threadId: String(props.threadId) });
      } else {
        navigation.dispatch(StackActions.push("NewTaskFile", { ...params, cwd: props.cwd }));
      }
      return true;
    }
    if (media.kind === "video") setExpandedVideo(media.source);
    else setExpandedFile(media.source);
    return true;
  };
  const onImagePress = (href: string) => {
    openMedia(href, true);
  };
  const onLinkPress = (href: string) => {
    if (props.onLinkPress?.(href) === true) return;
    if (!openMedia(href)) void tryOpenWebLink(href, "markdown-link");
  };

  const openAnnotationSheet = (match: MarkdownFileAnnotationMatch) => {
    if (props.threadId === null) {
      return;
    }
    setPassageSelection(null);
    const target = buildFileCommentTarget({
      filePath: props.relativePath,
      contents: props.markdown,
      startLine: match.startLine,
      endLine: match.endLine,
    });
    const scope = reviewCommentSelectionScope(
      sheetId,
      scopedThreadKey(props.environmentId, props.threadId),
      { id: target.sectionId, content: props.markdown },
    );
    if (scope === null) {
      return;
    }
    setReviewCommentTarget(scope, target);
    navigation.navigate("ThreadReviewComment", {
      environmentId: props.environmentId,
      threadId: props.threadId,
    });
  };
  const handleAnnotateSelection = (
    selectedText: string,
    chunkText: string,
    chunkStartLine: number,
    definitions: string,
  ) => {
    if (props.threadId === null || !selectedText.trim()) {
      return;
    }
    const matches = findMarkdownFileAnnotationMatches(
      chunkText,
      chunkStartLine,
      selectedText,
      definitions,
    );
    if (matches.length === 0) {
      Dialog.alert(
        gt`Unable to locate passage`,
        gt`Select more surrounding text to annotate this passage accurately.`,
      );
      return;
    }
    if (matches.length === 1) {
      openAnnotationSheet(matches[0]!);
      return;
    }
    setPassageSelection({ markdown: props.markdown, matches });
  };

  const refreshControl = props.onRefresh ? (
    <RefreshControl refreshing={isPullRefreshing} onRefresh={() => void handlePullToRefresh()} />
  ) : undefined;
  const annotateLabel = gt({ context: "verb, annotate selected text" })`Annotate`;
  const renderMarkdown = (
    renderedMarkdown: string,
    chunkText: string,
    chunkStartLine: number,
    definitions: string,
  ) => (
    <SelectableMarkdownText
      markdown={renderedMarkdown}
      fileEmbedLabel={(href) =>
        markdownFileEmbedLabel(
          href,
          {
            environmentId: props.environmentId,
            threadId: props.threadId ?? undefined,
            workspaceRoot: markdownDirectory,
            captured: props.captured,
          },
          false,
        )
      }
      {...(props.onCiteText
        ? {
            citeLabel: props.citeLabel ?? gt({ context: "verb, cite selected text" })`Cite`,
            onCiteText: props.onCiteText,
          }
        : props.threadId !== null
          ? {
              citeLabel: annotateLabel,
              onCiteText: (selectedText: string) =>
                handleAnnotateSelection(selectedText, chunkText, chunkStartLine, definitions),
            }
          : {})}
      onLinkPress={onLinkPress}
      renderImage={renderImage}
      resolveImageSource={resolveImageSource}
      onImagePress={onImagePress}
      textStyle={styles.nativeTextStyle}
    />
  );
  const modals = (
    <>
      <FilePreviewModal source={expandedFile} onRequestClose={() => setExpandedFile(null)} />
      <VideoPreviewModal source={expandedVideo} onRequestClose={() => setExpandedVideo(null)} />
      {passageChoices.length > 0 && props.threadId !== null ? (
        <Sheet title={gt`Choose passage`} onClose={() => setPassageSelection(null)}>
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: 20 }}
          >
            <ListSection
              title={gt`This text appears more than once. Choose the passage you selected.`}
            >
              {passageChoices.map((match) => (
                <ListActionRow
                  key={`${match.startLine}:${match.endLine}`}
                  label={
                    match.startLine === match.endLine
                      ? gt`Line ${{ line: match.startLine }}`
                      : gt`Lines ${{ start: match.startLine }}-${{ end: match.endLine }}`
                  }
                  description={match.preview}
                  onPress={() => openAnnotationSheet(match)}
                />
              ))}
            </ListSection>
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  );
  const markdown = maskMarkdownFrontmatter(props.markdown);

  // Only chunks near the viewport mount, so only they pay for the JS rewrites and native parse.
  const { chunks, definitions } = splitMarkdown(markdown);
  const chunkStartLines = computeMarkdownChunkStartLines(chunks);
  if (chunks.some((chunk) => chunk.text.length > LARGE_MARKDOWN_CHUNK_MAX_CHARS)) {
    return (
      <LargeMarkdownSourceFallback
        contents={props.markdown}
        environmentId={props.environmentId}
        path={props.relativePath}
        threadId={props.threadId}
        onCiteText={props.onCiteText}
        onRefresh={props.onRefresh}
      />
    );
  }
  return (
    <View className="flex-1 bg-sheet">
      <LegendList
        renderScrollComponent={NativeScrollView}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={refreshControl}
        data={chunks}
        keyExtractor={(_chunk, index) => String(index)}
        estimatedItemSize={
          (styles.nativeTextStyle.lineHeight *
            chunks.reduce((lines, chunk) => lines + chunk.lines, 0)) /
          chunks.length
        }
        recycleItems={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 18 }}
        ItemSeparatorComponent={ChunkSeparator}
        renderItem={({ item, index }) => (
          <View className="mx-auto w-full max-w-[760px]">
            {renderMarkdown(
              withMarkdownDefinitions(item.text, definitions),
              item.text,
              chunkStartLines[index] ?? 1,
              definitions,
            )}
          </View>
        )}
      />
      {modals}
    </View>
  );
}

function LargeMarkdownSourceFallback(props: {
  readonly contents: string;
  readonly environmentId: EnvironmentId;
  readonly path: string;
  readonly threadId: ThreadId | null;
  readonly onCiteText?: (selectedText: string) => void;
  readonly onRefresh?: () => Promise<void> | void;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [sheetId] = useState(nextReviewSheetId);
  const [selectedRange, setSelectedRange] = useState<{
    readonly startLine: number;
    readonly endLine: number;
  } | null>(null);
  const annotationsEnabled = props.threadId !== null || props.onCiteText !== undefined;
  const selectedRowIds =
    annotationsEnabled && selectedRange
      ? Array.from({ length: selectedRange.endLine - selectedRange.startLine + 1 }, (_, index) =>
          nativeSourceRowId(selectedRange.startLine - 1 + index),
        )
      : undefined;
  const handlePressLine = (input: {
    readonly rowId: string;
    readonly gesture: "tap" | "longPress";
  }) => {
    const match = /^source-line:(\d+)$/.exec(input.rowId);
    if (!match) return;
    const line = Number(match[1]) + 1;
    if (input.gesture === "longPress" && selectedRange !== null) {
      setSelectedRange({
        startLine: Math.min(selectedRange.startLine, line),
        endLine: Math.max(selectedRange.endLine, line),
      });
      return;
    }
    setSelectedRange({ startLine: line, endLine: line });
  };
  const openComment = () => {
    if (!selectedRange) return;
    if (props.onCiteText) {
      const selectedText = props.contents
        .split(/\r?\n/)
        .slice(selectedRange.startLine - 1, selectedRange.endLine)
        .join("\n");
      setSelectedRange(null);
      props.onCiteText(selectedText);
      return;
    }
    if (props.threadId === null) return;
    const target = buildFileCommentTarget({
      filePath: props.path,
      contents: props.contents,
      startLine: selectedRange.startLine,
      endLine: selectedRange.endLine,
    });
    const scope = reviewCommentSelectionScope(
      sheetId,
      scopedThreadKey(props.environmentId, props.threadId),
      { id: target.sectionId, content: props.contents },
    );
    if (!scope) return;
    setReviewCommentTarget(scope, target);
    setSelectedRange(null);
    navigation.navigate("ThreadReviewComment", {
      environmentId: props.environmentId,
      threadId: props.threadId,
    });
  };
  const selectionAction =
    annotationsEnabled && selectedRange
      ? {
          title:
            selectedRange.startLine === selectedRange.endLine
              ? gt`Line ${{ line: selectedRange.startLine }}`
              : gt`Lines ${{ first: selectedRange.startLine }}-${{ last: selectedRange.endLine }}`,
          subtitle: null,
          onOpenComment: openComment,
          onQuote: null,
        }
      : null;
  return (
    <View className="relative flex-1">
      <SourceFileSurface
        contents={props.contents}
        path={props.path}
        selectedRowIds={selectedRowIds}
        onPressLine={annotationsEnabled ? handlePressLine : undefined}
        onRefresh={props.onRefresh}
      />
      <ReviewSelectionActionBar
        bottomInset={insets.bottom}
        action={selectionAction}
        onClear={() => setSelectedRange(null)}
      />
    </View>
  );
}

function ChunkSeparator() {
  return <View className="h-5" />;
}
