import { StackActions, useNavigation } from "@react-navigation/native";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, type ThreadIssueLink } from "@t3tools/contracts";

import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentServerConfigsAtom } from "../../state/server";
import { linkedIssueRouteParams, resolveThreadIssuesTarget } from "./linkedIssueNavigation";

export function useOpenLinkedIssue(options?: { readonly replace?: boolean }) {
  const navigation = useNavigation();
  const replace = options?.replace === true;
  return async (
    environmentId: EnvironmentId | string,
    link: ThreadIssueLink,
    sourceThreadId?: string,
  ) => {
    const envId = EnvironmentId.make(String(environmentId));
    const issuesEnabled =
      appAtomRegistry.get(environmentServerConfigsAtom).get(envId)?.environment.capabilities
        .issues === true;
    if (!issuesEnabled) {
      return tryOpenWebLink(link.url, "external-link");
    }
    const params = linkedIssueRouteParams(envId, link, sourceThreadId);
    if (replace) navigation.dispatch(StackActions.replace("Issue", params));
    else navigation.dispatch(StackActions.push("Issue", params));
    return true;
  };
}

/** Called once per thread list so virtualized rows share one stable handler. */
export function useOpenThreadIssues() {
  const navigation = useNavigation();
  const openLinkedIssue = useOpenLinkedIssue();
  return (thread: EnvironmentThreadShell) => {
    const target = resolveThreadIssuesTarget(thread.issues);
    if (target === null) return;
    if (target.kind === "single") {
      void openLinkedIssue(thread.environmentId, target.link, String(thread.id));
      return;
    }
    navigation.navigate("ThreadIssues", {
      environmentId: String(thread.environmentId),
      threadId: String(thread.id),
    });
  };
}
