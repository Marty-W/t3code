import { useAtomValue } from "@effect/atom-react";
import { useNowMinuteMs } from "../../lib/clock";
import { projectDirectoryAtom } from "./projectsHubStore";
import { deriveSortHygiene } from "./sortHygieneState";
import { useProjectsIssuesSweep } from "./useProjectsIssuesSweep";

export function useSortHygiene() {
  const directory = useAtomValue(projectDirectoryAtom);
  const { specs, openIssues } = useProjectsIssuesSweep();
  const nowMs = useNowMinuteMs();
  return deriveSortHygiene({ directory, specs, openIssues, nowMs });
}
