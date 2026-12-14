import { COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS } from "@t3tools/contracts";
import annotationScript from "@t3tools/mobile-preview-annotation";
import { Directory, File, Paths } from "expo-file-system";
import { useGT } from "gt-react-native";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Image, Platform, ScrollView, ToastAndroid, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ControlPill } from "../../components/ui/ControlPill";
import * as Dialog from "../../components/ui/Dialog";
import { IconButton } from "../../components/ui/IconButton";
import { Sheet } from "../../components/ui/Sheet";
import { COMPOSER_ATTACHMENT_DIRECTORY } from "../../lib/composerAttachmentFiles";
import { removePersistedComposerAttachmentFile } from "../../lib/composerImages";
import { uuidv4 } from "../../lib/uuid";
import { insertComposerDraftContext } from "../../state/use-composer-drafts";
import { localPreviewUrlForDevice } from "./browserTabs";
import type { start as startOverlay } from "./preview-annotation.browser";
import {
  previewAnnotationDraft,
  readPreviewSelection,
  type PreviewSelection,
} from "./previewAnnotation";
import type { TunnelNavigation, TunnelWebViewRef } from "./TunnelWebView";

type Session = {
  id: string;
  drawing: boolean;
  selection: PreviewSelection | null;
  snapshot: { selection: PreviewSelection; png: string } | null;
};

export function usePreviewAnnotation(
  webView: RefObject<TunnelWebViewRef | null>,
  page: TunnelNavigation | null,
  draftKey: string | null,
) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const active = useRef<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    setSession(null);
    setCapturing(false);
    void webView.current
      ?.evaluateAnnotation(
        null,
        'window.__t3Annotation?.("stop"); delete window.__t3Annotation; true',
      )
      .catch(() => {});
  }, [webView]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Disabling the tunnel leaves the WebView mounted behind the access notice.
  useEffect(() => {
    if (!draftKey) cancel();
  }, [draftKey, cancel]);
  if (
    Platform.OS !== "android" ||
    !draftKey ||
    !page ||
    page.loading ||
    !localPreviewUrlForDevice(page.url)
  ) {
    return { active: false, cancel };
  }

  const run = async (id: string, script: string) => {
    const ok = await webView.current?.evaluateAnnotation(id, script).catch(() => false);
    if (!ok && active.current === id && webView.current) {
      cancel();
      Dialog.alert(gt`Could not annotate this page`);
    }
  };
  const start = () => {
    if (active.current) return;
    const id = uuidv4();
    active.current = id;
    setSession({ id, drawing: false, selection: null, snapshot: null });
    void run(
      id,
      `(() => { ${annotationScript}\n window.__t3Annotation = T3AnnotationStream.start(${JSON.stringify(id)}); return true; })()`,
    );
  };
  const onChange = (id: string, payload: string) => {
    if (id !== active.current) return;
    const selection = readPreviewSelection(payload);
    setSession((current) => (current?.id === id ? { ...current, selection } : current));
  };
  const command = (action: Parameters<ReturnType<typeof startOverlay>>[0]) => {
    if (!session) return;
    setSession({ ...session, drawing: action === "draw", selection: null });
    void run(session.id, `window.__t3Annotation("${action}"); true`);
  };
  const capture = async () => {
    if (!session?.selection || capturing) return;
    const { id, selection } = session;
    setCapturing(true);
    const png = await webView.current?.captureAnnotation(id, selection.crop).catch(() => null);
    if (active.current !== id || !webView.current) return;
    setCapturing(false);
    if (!png) return Dialog.alert(gt`Could not capture this selection`);
    setSession((current) =>
      current?.selection === selection ? { ...current, snapshot: { selection, png } } : current,
    );
  };
  const selected = session?.selection;
  const element = selected?.kind === "element" ? selected : null;
  const hint = element
    ? [element.path[element.index], element.element.componentName].filter(Boolean).join(" · ")
    : session?.drawing
      ? gt`Draw on the page`
      : gt`Tap an element or drag a box`;

  return {
    active: session !== null,
    cancel,
    onChange,
    toggle: (
      <ControlPill
        icon={session ? "checkmark" : "square.and.pencil"}
        variant={session ? "primary" : "circle"}
        accessibilityLabel={session ? gt`Done` : gt`Annotate`}
        onPress={session ? cancel : start}
      />
    ),
    toolbar: session ? (
      <View className="bg-sheet-solid" style={{ paddingBottom: insets.bottom }}>
        <View className="flex-row items-center gap-1 px-2 py-1">
          <IconButton
            icon="target"
            accessibilityLabel={gt`Select`}
            selected={!session.drawing}
            variant={!session.drawing ? "primary" : "standard"}
            onPress={() => command("pick")}
          />
          <IconButton
            icon="pencil"
            accessibilityLabel={gt`Draw on the page`}
            selected={session.drawing}
            variant={session.drawing ? "primary" : "standard"}
            onPress={() => command("draw")}
          />
          <AppText numberOfLines={2} className="flex-1 text-center text-xs text-foreground">
            {hint}
          </AppText>
          {element ? (
            <>
              <IconButton
                icon="arrow.up"
                accessibilityLabel={gt`Select parent`}
                disabled={element.index + 1 >= element.path.length}
                onPress={() => command("parent")}
              />
              <IconButton
                icon="arrow.down"
                accessibilityLabel={gt`Select child`}
                disabled={element.index === 0}
                onPress={() => command("child")}
              />
            </>
          ) : null}
          <IconButton
            icon="plus.bubble"
            variant="primary"
            accessibilityLabel={gt`Add comment`}
            disabled={!selected || capturing}
            onPress={() => void capture()}
          />
        </View>
        {session.snapshot ? (
          <AnnotationSheet
            snapshot={session.snapshot}
            page={page}
            draftKey={draftKey}
            isCurrent={() => active.current === session.id && webView.current !== null}
            onCancel={() => setSession((current) => current && { ...current, snapshot: null })}
            onAdded={cancel}
          />
        ) : null}
      </View>
    ) : null,
  };
}

async function savePreviewPng(png: string) {
  const id = uuidv4();
  const name = "preview.png";
  const directory = new Directory(Paths.document, COMPOSER_ATTACHMENT_DIRECTORY);
  const file = new File(directory, `${id}-${name}`);
  try {
    directory.create({ idempotent: true, intermediates: true });
    await file.write(png, { encoding: "base64" });
    const sizeBytes = file.size;
    if (!sizeBytes) throw new Error("Empty preview PNG");
    return {
      id,
      type: "image" as const,
      name,
      mimeType: "image/png",
      sizeBytes,
      fileUri: file.uri,
      previewUri: file.uri,
    };
  } catch (error) {
    await removePersistedComposerAttachmentFile(file.uri);
    throw error;
  }
}

function AnnotationSheet(props: {
  snapshot: NonNullable<Session["snapshot"]>;
  page: TunnelNavigation;
  draftKey: string;
  isCurrent: () => boolean;
  onCancel: () => void;
  onAdded: () => void;
}) {
  const gt = useGT();
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const { selection, png } = props.snapshot;
  const attach = async () => {
    if (!comment.trim() || saving || !props.isCurrent()) return;
    setSaving(true);
    const attachment = await savePreviewPng(png).catch(() => null);
    setSaving(false);
    if (!props.isCurrent()) {
      if (attachment) void removePersistedComposerAttachmentFile(attachment.fileUri);
      return;
    }
    if (!attachment) return Dialog.alert(gt`Could not add annotation to draft`);
    const content = previewAnnotationDraft(selection, props.page, comment, attachment);
    if (!insertComposerDraftContext(props.draftKey, content)) {
      Dialog.alert(
        gt`Too many context items`,
        gt`Remove some context from the draft and try again.`,
      );
      return;
    }
    props.onAdded();
    ToastAndroid.show(gt`Added to draft`, ToastAndroid.SHORT);
  };
  return (
    <Sheet title={gt`Add comment`} onClose={props.onCancel} dismissDisabled={saving}>
      <ScrollView
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-2 px-4 py-3"
      >
        <Image
          source={{ uri: `data:image/png;base64,${png}` }}
          className="h-20 w-full"
          resizeMode="contain"
        />
        {selection.kind === "element" ? (
          <AppText numberOfLines={1} className="font-mono text-xs text-foreground-muted">
            {selection.element.selector || selection.element.tagName}
          </AppText>
        ) : null}
        <AppTextInput
          multiline
          className="h-18"
          placeholder={gt`Add comment`}
          accessibilityLabel={gt`Add comment`}
          maxLength={COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS}
          textAlignVertical="top"
          value={comment}
          onChangeText={setComment}
        />
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Button
            size="compact"
            tone="text"
            label={gt`Cancel`}
            onPress={props.onCancel}
            disabled={saving}
          />
          <Button
            size="compact"
            tone="primary"
            label={gt`Add to draft`}
            onPress={() => void attach()}
            loading={saving}
            disabled={!comment.trim()}
          />
        </View>
      </ScrollView>
    </Sheet>
  );
}
