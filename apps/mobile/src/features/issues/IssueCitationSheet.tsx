import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import {
  formatIssueCommentQuote,
  formatIssueThreadQuote,
  type IssueCitationDraft,
  type IssueCitationThreadTarget,
} from "./issueCitation";

export function IssueCitationSheet(props: {
  readonly displayKey: string;
  readonly citation: IssueCitationDraft;
  readonly canComment: boolean;
  readonly threads: ReadonlyArray<IssueCitationThreadTarget>;
  readonly onClose: () => void;
  readonly onQuoteInComment: (markdown: string) => void;
  readonly onQuoteInThread: (threadId: string, markdown: string) => void;
  readonly onQuoteInNewThread: (markdown: string) => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState("");
  const { citation, displayKey } = props;
  const sourceLabel =
    citation.source.kind === "comment"
      ? citation.source.author
        ? gt("{key} · {author}", { key: displayKey, author: citation.source.author })
        : gt("{key} · Comment", { key: displayKey })
      : gt("{key} · Description", { key: displayKey });

  const commentQuote = () => formatIssueCommentQuote({ text: citation.text, note });
  const threadQuote = () =>
    formatIssueThreadQuote({
      displayKey,
      text: citation.text,
      source: citation.source,
      note,
    });

  return (
    <Sheet title={gt("Cite", { $context: "noun, a quoted passage" })} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          gap: 14,
          paddingBottom: Math.max(20, insets.bottom),
        }}
      >
        <View className="gap-1.5 rounded-2xl bg-grouped-card px-3.5 py-3">
          <Text textRole="caption" className="text-foreground-muted" numberOfLines={1}>
            {sourceLabel}
          </Text>
          <View className="flex-row gap-2.5">
            <View className="w-1 rounded-full bg-primary" />
            <Text
              textRole="footnote"
              numberOfLines={3}
              ellipsizeMode="tail"
              className="min-w-0 flex-1 text-foreground"
            >
              {citation.text}
            </Text>
          </View>
        </View>

        <ListSection title={gt("Note", { $context: "noun, optional annotation on a quote" })}>
          <TextInput
            accessibilityLabel={gt("Add an optional note")}
            placeholder={gt("Add an optional note…")}
            value={note}
            onChangeText={setNote}
            multiline
            className="min-h-11 bg-grouped-card px-4 py-2.5 text-base text-foreground placeholder:text-foreground-muted"
          />
        </ListSection>

        <ListSection title={gt("Quote in")}>
          {props.canComment ? (
            <ListActionRow
              icon="bubble.left"
              label={gt("Issue comment")}
              description={gt("Insert blockquote into this issue's comment box")}
              onPress={() => props.onQuoteInComment(commentQuote())}
            />
          ) : null}
          {props.threads.map((thread) => (
            <ListActionRow
              key={thread.id}
              icon={thread.isSource ? "arrow.uturn.backward" : "bubble.left"}
              label={thread.title || gt("Untitled thread")}
              description={thread.isSource ? gt("Current thread") : gt("Linked thread")}
              onPress={() => props.onQuoteInThread(thread.id, threadQuote())}
            />
          ))}
          <ListActionRow
            icon="square.and.pencil"
            label={gt("New thread")}
            description={gt("Start a new thread with this quote")}
            onPress={() => props.onQuoteInNewThread(threadQuote())}
          />
          <ListActionRow
            icon="doc.on.doc"
            label={gt("Copy quote")}
            onPress={() => {
              void copyTextWithHaptic(commentQuote());
              props.onClose();
            }}
          />
        </ListSection>
      </ScrollView>
    </Sheet>
  );
}
