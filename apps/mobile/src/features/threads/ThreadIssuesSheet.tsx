import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { LegendList } from "@legendapp/list/react-native";
import { part, plural, useGT } from "gt-react-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useThreadSelection } from "../../state/use-thread-selection";
import { LinkedIssueRow, linkedIssueKey } from "./LinkedIssueList";
import { useOpenLinkedIssue } from "./use-open-thread-issues";

export function ThreadIssuesSheet(
  _props: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }>,
) {
  const navigation = useNavigation();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { selectedThread } = useThreadSelection();
  const issues = selectedThread?.issues ?? [];
  const openLinkedIssue = useOpenLinkedIssue({ replace: true });

  const content = (
    <View className="flex-1 bg-screen">
      {/* oxlint-disable-next-line t3code/require-registered-list-scroll -- Sheet content; sheets sit outside workspace columns and keep their own header handling. */}
      <LegendList
        data={issues}
        keyExtractor={linkedIssueKey}
        renderItem={({ item, index }) =>
          selectedThread ? (
            <LinkedIssueRow
              environmentId={selectedThread.environmentId}
              link={item}
              separator={index < issues.length - 1}
              mountScope="linked-items"
              onOpen={(link) =>
                openLinkedIssue(selectedThread.environmentId, link, String(selectedThread.id))
              }
            />
          ) : null
        }
        estimatedItemSize={76}
        recycleItems
        alwaysBounceVertical
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 8,
        }}
        ListHeaderComponent={
          issues.length > 0 ? (
            <Text className="px-4 pt-2 pb-1 text-xs text-foreground-muted">
              {gt`${plural(
                { count: issues.length },
                {
                  one: part`${{ count: issues.length }} linked`,
                  other: part`${{ count: issues.length }} linked`,
                },
              )}`}
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <Text className="pt-6 text-center text-sm text-foreground-muted">
            {gt`No linked issues.`}
          </Text>
        }
      />
    </View>
  );

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader title={gt`Linked issues`} onClose={() => navigation.goBack()} />
      <ScreenContent>{content}</ScreenContent>
    </View>
  );
}
