import {
  activeSheetModels,
  buildSheetLineDiff,
  INHERIT_ALIASES,
  modelOf,
  previewBulkSwap,
  splitModelOptions,
  validatePresetName,
  type BulkSwapChange,
  type BulkSwapEffortMode,
  type InheritAlias,
  type RosterDiffItem,
  type RosterOffer,
  type RosterPreset,
  type RosterRow,
} from "@t3tools/client-runtime/model-roster";
import { T, useGT, useMessages, Var, part, plural } from "gt-react";
import { BookmarkIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

type SwapTarget =
  | { readonly kind: "inherit"; readonly alias: InheritAlias }
  | { readonly kind: "target"; readonly provider: string; readonly model: string };

const EFFORT_AUTO_VALUE = "__auto__";

function encodeSwapTarget(target: SwapTarget): string {
  return target.kind === "inherit"
    ? `inherit:${target.alias}`
    : `target:${target.provider}/${target.model}`;
}

function decodeSwapTarget(encoded: string): SwapTarget | null {
  if (encoded.startsWith("inherit:")) {
    const alias = encoded.slice("inherit:".length);
    if ((INHERIT_ALIASES as readonly string[]).includes(alias)) {
      return { kind: "inherit", alias: alias as InheritAlias };
    }
    return null;
  }
  if (encoded.startsWith("target:")) {
    const rest = encoded.slice("target:".length);
    const slash = rest.indexOf("/");
    if (slash <= 0 || slash === rest.length - 1) return null;
    return { kind: "target", provider: rest.slice(0, slash), model: rest.slice(slash + 1) };
  }
  return null;
}

export function ModelRosterBulkSwapDialog({
  open,
  rows,
  offer,
  onApply,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly rows: readonly RosterRow[];
  readonly offer: RosterOffer;
  readonly onApply: (changes: readonly BulkSwapChange[]) => void;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const activeModels = activeSheetModels(rows);
  const [selectedSourceKey, setSelectedSourceKey] = useState<string>("");
  const sourceKey = activeModels.some((item) => item.key === selectedSourceKey)
    ? selectedSourceKey
    : (activeModels[0]?.key ?? "");
  const [encodedTarget, setEncodedTarget] = useState<string>("");
  const [effortMode, setEffortMode] = useState<BulkSwapEffortMode>({ kind: "auto" });

  const target = encodedTarget ? decodeSwapTarget(encodedTarget) : null;
  const targetModel =
    target?.kind === "target" ? modelOf(offer, target.provider, target.model) : null;
  const primaryOption = splitModelOptions(targetModel, [], messages).primary;
  const changes = target ? previewBulkSwap(rows, sourceKey, target, effortMode, offer) : [];

  const sourceItem = activeModels.find((item) => item.key === sourceKey) ?? null;
  const targetLabel =
    target === null
      ? gt`Select replacement model…`
      : target.kind === "inherit"
        ? target.alias
        : `${target.provider}/${target.model}`;
  const effortValue = effortMode.kind === "auto" ? EFFORT_AUTO_VALUE : effortMode.value;
  const effortLabel =
    effortMode.kind === "auto"
      ? gt`Keep current (auto)`
      : (primaryOption?.values.find((choice) => choice.id === effortMode.value)?.label ??
        effortMode.value);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setEncodedTarget("");
      setEffortMode({ kind: "auto" });
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <T>Bulk model swap</T>
          </DialogTitle>
          <DialogDescription>
            <T>Replace an active model across every matching role and panel seat.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {activeModels.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>No concrete provider/model entries are active in the current roster.</T>
            </p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="bulk-swap-source">
                  <T>Replace</T>
                </Label>
                <Select
                  value={sourceKey}
                  onValueChange={(next) => {
                    if (next) setSelectedSourceKey(next);
                  }}
                >
                  <SelectTrigger id="bulk-swap-source" aria-label={gt`Model to replace`}>
                    <SelectValue>
                      {sourceItem
                        ? gt`${{ model: sourceItem.key }} (${plural(
                            { count: sourceItem.roleCount },
                            {
                              one: part`${{ count: sourceItem.roleCount }} role`,
                              other: part`${{ count: sourceItem.roleCount }} roles`,
                            },
                          )})`
                        : gt`Select model…`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false}>
                    {activeModels.map((item) => (
                      <SelectItem key={item.key} value={item.key}>
                        <span className="font-mono text-xs">{item.key}</span>
                        <span className="ms-2 text-xs text-muted-foreground">
                          {gt`(${plural(
                            { count: item.roleCount },
                            {
                              one: part`${{ count: item.roleCount }} role`,
                              other: part`${{ count: item.roleCount }} roles`,
                            },
                          )})`}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bulk-swap-target">
                  <T>With</T>
                </Label>
                <Select
                  value={encodedTarget}
                  onValueChange={(next) => {
                    setEncodedTarget(next ?? "");
                    setEffortMode({ kind: "auto" });
                  }}
                >
                  <SelectTrigger id="bulk-swap-target" aria-label={gt`Replacement model`}>
                    <SelectValue>{targetLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup alignItemWithTrigger={false} className="max-h-72">
                    <SelectGroup>
                      <SelectGroupLabel>
                        <T>Inherit</T>
                      </SelectGroupLabel>
                      {INHERIT_ALIASES.map((alias) => (
                        <SelectItem
                          key={alias}
                          value={encodeSwapTarget({ kind: "inherit", alias })}
                        >
                          <span className="font-mono text-xs">{alias}</span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                    {offer.providers.map((provider) => (
                      <div key={provider.id}>
                        <SelectSeparator />
                        <SelectGroup>
                          <SelectGroupLabel>{provider.label}</SelectGroupLabel>
                          {provider.models.map((model) => (
                            <SelectItem
                              key={`${provider.id}/${model.id}`}
                              value={encodeSwapTarget({
                                kind: "target",
                                provider: provider.id,
                                model: model.id,
                              })}
                            >
                              <span className="font-mono text-xs">
                                {`${provider.id}/${model.id}`}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </div>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              {primaryOption ? (
                <div className="space-y-1.5">
                  <Label htmlFor="bulk-swap-effort">{primaryOption.label}</Label>
                  <Select
                    value={effortValue}
                    onValueChange={(next) => {
                      if (!next || next === EFFORT_AUTO_VALUE) {
                        setEffortMode({ kind: "auto" });
                      } else {
                        setEffortMode({ kind: "explicit", value: next });
                      }
                    }}
                  >
                    <SelectTrigger id="bulk-swap-effort" aria-label={primaryOption.label}>
                      <SelectValue>{effortLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup alignItemWithTrigger={false}>
                      <SelectItem value={EFFORT_AUTO_VALUE}>
                        <T>Keep current (auto)</T>
                      </SelectItem>
                      {primaryOption.values.map((choice) => (
                        <SelectItem key={choice.id} value={choice.id}>
                          {choice.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              ) : null}

              {target ? (
                <div className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      <T>Affected roles</T>
                    </span>
                    <Badge variant="secondary" size="sm">
                      {gt`${plural(
                        { count: changes.length },
                        {
                          one: part`${{ count: changes.length }} change`,
                          other: part`${{ count: changes.length }} changes`,
                        },
                      )}`}
                    </Badge>
                  </div>
                  {changes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      <T>No entries would change with this selection.</T>
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {changes.map((change) => (
                        <div key={`${change.role}:${change.entryIndex}`} className="space-y-0.5">
                          <div className="text-xs font-medium text-foreground">{change.role}</div>
                          <div className="font-mono text-xs text-destructive-foreground">
                            {`- ${change.before}`}
                          </div>
                          <div className="font-mono text-xs text-success-foreground">
                            {`+ ${change.after}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" size="sm" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            size="sm"
            disabled={changes.length === 0}
            onClick={() => {
              onApply(changes);
              handleOpenChange(false);
            }}
          >
            <T>Apply swap</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function ModelRosterPresetsPopover({
  presets,
  disabled,
  canApply,
  onSave,
  onApply,
  onDelete,
}: {
  readonly presets: readonly RosterPreset[];
  readonly disabled: boolean;
  readonly canApply: boolean;
  readonly onSave: (name: string) => void;
  readonly onApply: (preset: RosterPreset) => void;
  readonly onDelete: (name: string) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const validName = validatePresetName(name);
  const showNameError = name.trim().length > 0 && validName === null;

  const submitSave = () => {
    if (!validName) return;
    onSave(validName);
    setName("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        render={<Button variant="outline" size="sm" disabled={disabled} />}
      >
        <BookmarkIcon className="size-3.5" />
        <span>
          {presets.length > 0 ? (
            <T>
              Presets (<Var>{presets.length}</Var>)
            </T>
          ) : (
            <T>Presets</T>
          )}
        </span>
      </PopoverTrigger>
      <PopoverPopup align="end" width="md">
        <div className="space-y-3">
          <div className="space-y-1">
            <PopoverTitle>
              <T>Saved rosters</T>
            </PopoverTitle>
            <p className="text-xs text-muted-foreground">
              <T>Save the current draft in this browser or load a saved preset.</T>
            </p>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitSave();
            }}
          >
            <Input
              size="compact"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={gt`Preset name…`}
              aria-label={gt`Preset name`}
              aria-invalid={showNameError || undefined}
            />
            <Button type="submit" size="compact" disabled={validName === null}>
              <T>Save preset</T>
            </Button>
          </form>
          {showNameError ? (
            <p className="text-xs text-destructive-foreground">
              <T>Use 1–80 characters without slashes, ?, #, or control characters.</T>
            </p>
          ) : null}
          {presets.length === 0 ? (
            <p className="py-2 text-center text-xs text-muted-foreground">
              <T>No saved presets yet.</T>
            </p>
          ) : (
            <div className="max-h-60 space-y-1 overflow-y-auto">
              {presets.map((preset) => (
                <div
                  key={preset.name}
                  className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">
                      {preset.name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {gt`${plural(
                        { count: Object.keys(preset.rows).length },
                        {
                          one: part`${{ count: Object.keys(preset.rows).length }} role`,
                          other: part`${{ count: Object.keys(preset.rows).length }} roles`,
                        },
                      )}`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!canApply}
                      onClick={() => {
                        onApply(preset);
                        setOpen(false);
                      }}
                    >
                      <T>Apply</T>
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost-destructive"
                      aria-label={gt`Delete preset ${{ name: preset.name }}`}
                      onClick={() => onDelete(preset.name)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function ModelRosterDiffDialog({
  open,
  diffs,
  beforeMarkdown,
  afterMarkdown,
  canSave,
  saving,
  onSave,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly diffs: readonly RosterDiffItem[];
  readonly beforeMarkdown: string;
  readonly afterMarkdown: string;
  readonly canSave: boolean;
  readonly saving: boolean;
  readonly onSave: () => void;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const lineDiff = buildSheetLineDiff(beforeMarkdown, afterMarkdown);
  const seenLines = new Map<string, number>();
  const keyedDiffLines = lineDiff.map((line) => {
    const base = `${line.kind}:${line.text}`;
    const occurrence = (seenLines.get(base) ?? 0) + 1;
    seenLines.set(base, occurrence);
    return { ...line, key: `${base}#${occurrence}` };
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>Pending model roster changes</T>
          </DialogTitle>
          <DialogDescription>
            <T>Review per-role updates and the unified diff before writing models.md to disk.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <T>Modified roles</T>
              </h3>
              <div className="space-y-2">
                {diffs.map((item) => (
                  <div
                    key={item.role}
                    className="space-y-0.5 rounded-lg border border-border/60 bg-muted/30 p-3"
                  >
                    <div className="text-sm font-medium text-foreground">{item.role}</div>
                    {item.before ? (
                      <div className="font-mono text-xs text-destructive-foreground">
                        {`- ${item.before}`}
                      </div>
                    ) : null}
                    <div className="font-mono text-xs text-success-foreground">
                      {`+ ${item.after}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <T>File diff</T>
              </h3>
              <pre className="max-h-72 overflow-auto rounded-lg border border-border/60 bg-muted/20 p-3 font-mono text-xs leading-5">
                {keyedDiffLines.map((line) => {
                  const prefix = line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " ";
                  return (
                    <div
                      key={line.key}
                      className={cn(
                        "whitespace-pre",
                        line.kind === "removed" && "bg-destructive/10 text-destructive-foreground",
                        line.kind === "added" && "bg-success/10 text-success-foreground",
                        line.kind === "context" && "text-muted-foreground",
                      )}
                    >
                      {`${prefix} ${line.text}`}
                    </div>
                  );
                })}
              </pre>
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" size="sm" />}>
            <T>Close</T>
          </DialogClose>
          <Button
            size="sm"
            disabled={!canSave || saving}
            onClick={() => {
              onSave();
              onOpenChange(false);
            }}
          >
            {saving ? <T>Saving…</T> : <T>Save to disk</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
