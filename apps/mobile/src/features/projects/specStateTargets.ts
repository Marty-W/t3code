import type { IssueState } from "@t3tools/contracts";

export function specStateTargets(
  scope: string,
  current: IssueState,
  allowed: readonly IssueState[],
) {
  const targets = scope.toUpperCase() === "ALL" ? [] : allowed;
  const find = (name: string) => targets.find((state) => state.name.toLowerCase() === name)?.name;
  const canceled = current.name.toLowerCase() === "canceled" || current.closeReason === "canceled";
  const open = !canceled && current.category === "open";
  const parked = current.name.toLowerCase() === "parked";
  return {
    park: open && !parked ? find("parked") : undefined,
    unpark: open && parked ? find("todo") : undefined,
    drop: open ? find("canceled") : undefined,
    restore: canceled ? find("todo") : undefined,
  };
}
