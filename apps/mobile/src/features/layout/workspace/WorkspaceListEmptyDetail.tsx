import { useRoute } from "@react-navigation/native";
import { use, type ReactNode } from "react";
import { useGT } from "gt-react-native";
import { Platform } from "react-native";

import { AppBar } from "../../../components/ui/AppBar";
import { Toolbar } from "../../../components/ui/Toolbar";
import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { NativeWorkspaceTabActivityContext } from "../../../native/v5-workspace-context";
import { NewTaskDraftScreen } from "../../threads/NewTaskDraftScreen";
import { ThreadScreenHost } from "../../threads/ThreadScreenHost";
import { useNewTaskFlow } from "../../threads/new-task-flow-provider";
import { useNewTaskProjectOptions } from "../../threads/useNewTaskProjectOptions";
import { useWorkspacePaneState } from "../adaptive-workspace-context";
import { WorkspaceEmptyDetail } from "../WorkspaceEmptyDetail";

export function WorkspaceListEmptyDetail(props: {
  readonly hasConnections: boolean;
  readonly onAddConnection: () => void;
  readonly onStartNewTask: () => void;
}) {
  const gt = useGT();
  const { panes } = useWorkspacePaneState();
  const empty = (
    <>
      <NativeStackScreenOptions
        options={{
          title: "",
          headerTitle: "",
          unstable_headerLeftItems: () => [],
          headerSearchBarOptions: undefined,
          unstable_headerRightItems: () => [],
          unstable_headerToolbarItems: () => [],
        }}
      />
      <Toolbar placement="left">
        <Toolbar.Button
          accessibilityLabel={gt`New task`}
          icon="square.and.pencil"
          onPress={props.onStartNewTask}
        />
      </Toolbar>
      <AppBar embedded title={gt({ context: "screen title, list of chat threads" })`Threads`} />
      <WorkspaceEmptyDetail
        onAddConnection={
          Platform.OS === "android" && !props.hasConnections ? props.onAddConnection : undefined
        }
        onStartNewTask={
          Platform.OS === "android" && panes.primarySidebarVisible
            ? undefined
            : props.onStartNewTask
        }
      />
    </>
  );
  return Platform.OS === "android" && props.hasConnections ? (
    <AndroidChatDetail fallback={empty} />
  ) : (
    empty
  );
}

function AndroidChatDetail({ fallback }: { readonly fallback: ReactNode }) {
  const route = useRoute();
  const { flowKey } = useNewTaskFlow();
  const active = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const { listScopes, scratchOption } = useNewTaskProjectOptions();
  if (!active || flowKey !== route.key || (!listScopes.length && !scratchOption?.ready))
    return fallback;
  return (
    <ThreadScreenHost>
      <NewTaskDraftScreen embeddedEmptyDetail />
    </ThreadScreenHost>
  );
}
