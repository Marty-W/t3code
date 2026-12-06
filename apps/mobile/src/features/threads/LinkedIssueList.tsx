import { threadIssueKeyOf, type EnvironmentId, type ThreadIssueLink } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";

import { RelativeTime } from "../../components/RelativeTime";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { cn } from "../../lib/cn";
import { useLinkedIssueDetail } from "../../state/issues";
import { issueStatus } from "../issues/issuePresentation";
import { PullRequestAvatar } from "../pull-requests/PullRequestPresentation";
import { linkedIssueDisplayLabel } from "./linkedIssueNavigation";

export function linkedIssueKey(link: ThreadIssueLink) {
  return threadIssueKeyOf(link);
}

export const LinkedIssueRow = memo(function LinkedIssueRow(props: {
  readonly environmentId: EnvironmentId;
  readonly link: ThreadIssueLink;
  readonly separator: boolean;
  readonly mountScope: "thread-details" | "linked-items";
  readonly onOpen: (link: ThreadIssueLink) => Promise<boolean>;
}) {
  const gt = useGT();
  const { environmentId, link, mountScope } = props;
  const detail = useLinkedIssueDetail(environmentId, link, mountScope);
  const status = detail ? issueStatus(detail.state) : null;
  const title = detail?.title ?? link.title;
  const commentCount = detail?.commentCount ?? 0;
  const keyLabel = linkedIssueDisplayLabel(link);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        gt`Issue ${{ key: link.displayKey }}, ${{ title }}`,
        status?.label,
        commentCount > 0
          ? gt`${plural(
              { count: commentCount },
              {
                one: part`${{ count: commentCount }} comment`,
                other: part`${{ count: commentCount }} comments`,
              },
            )}`
          : undefined,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={() => {
        void props.onOpen(link).then((opened) => {
          if (!opened) {
            Dialog.alert(gt`Unable to open issue`, gt`The issue could not be opened.`);
          }
        });
      }}
      className="flex-row gap-3 rounded-xl px-4 active:bg-row-hover"
    >
      <View className="self-start pt-2.5">
        <SymbolView
          name={status?.icon ?? "git.issue"}
          size={20}
          tintColorClassName={status?.tint ?? "accent-icon-muted"}
        />
      </View>
      <View
        className={cn(
          "min-w-0 flex-1 gap-1 py-2.5",
          props.separator && "border-b border-border-subtle",
        )}
      >
        <View className="flex-row items-center gap-1.5">
          {detail?.author ? <PullRequestAvatar actor={detail.author} size={16} /> : null}
          <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
            {keyLabel}
          </Text>
          {commentCount > 0 ? (
            <View className="shrink-0 flex-row items-center gap-1">
              <SymbolView name="bubble.left" size={12} tintColorClassName="accent-icon-muted" />
              <Text className="text-2xs tabular-nums text-foreground-muted">{commentCount}</Text>
            </View>
          ) : null}
          <Text className="text-2xs tabular-nums text-foreground-tertiary">
            <RelativeTime timestamp={detail?.updatedAt ?? link.linkedAt} />
          </Text>
        </View>
        <Text
          className="text-base leading-5 font-t3-medium text-foreground"
          numberOfLines={2}
          ellipsizeMode="tail"
        >
          {title}
        </Text>
      </View>
    </Pressable>
  );
});
