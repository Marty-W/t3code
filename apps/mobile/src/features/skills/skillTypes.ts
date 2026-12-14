import type {
  OrchestrationProjectShell,
  ProjectId,
  ProjectListEntriesInput,
  ProjectListEntriesResult,
  ProjectReadFileInput,
  ProjectReadFileResult,
  ProviderInstanceId,
  ServerProvider,
  ServerProviderWorkspaceSnapshot,
} from "@t3tools/contracts";

export const skillOrigins = [
  "core",
  "openbot-managed",
  "t3-pstack",
  "openbot-local",
  "repo-local",
  "external",
] as const;
export type SkillOrigin = (typeof skillOrigins)[number];

export interface SkillWorkspaceLocation {
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly relativeDir: string;
  readonly skillMdPath: string;
}

export interface SkillWorktreeRoot {
  readonly projectId: ProjectId;
  readonly cwd: string;
}

export interface SkillProviderState {
  readonly enabled: boolean;
  readonly invoke: "auto" | "typed";
  readonly descBytes: number;
  readonly providerName?: string;
}

export interface SkillCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly origin: SkillOrigin;
  readonly description: string;
  readonly invoke: "auto" | "typed";
  readonly descBytes: number;
  readonly providers: ReadonlyArray<ProviderInstanceId>;
  readonly providerStates?: Readonly<Partial<Record<ProviderInstanceId, SkillProviderState>>>;
  readonly enabled: boolean;
  readonly workspace: SkillWorkspaceLocation | null;
  readonly rawPath: string;
}

export interface SkillQueuedNote {
  readonly id: string;
  readonly source: "annotation" | "section-tweak" | "trigger-edit" | "fulltext-edit";
  readonly file: string;
  readonly heading?: string;
  readonly lineNumber?: number;
  readonly quote?: string;
  readonly editedText?: string;
  readonly note: string;
}

export interface SkillCatalogProject extends Pick<
  OrchestrationProjectShell,
  "id" | "title" | "workspaceRoot" | "trackedFolders" | "archivedAt"
> {
  readonly isScratch?: boolean;
}

export interface SkillCatalogProvider extends Pick<
  ServerProvider,
  "instanceId" | "enabled" | "skills"
> {
  readonly workspaceSnapshots?: ReadonlyArray<
    Pick<ServerProviderWorkspaceSnapshot, "skills"> & { readonly cwd?: string }
  >;
}

export interface ParsedSkillFrontmatter {
  readonly name: string | null;
  readonly description: string;
  readonly invoke: SkillCatalogItem["invoke"];
  readonly userInvocable: boolean;
  readonly descBytes: number;
  readonly body: string;
}

export interface DiscoveredWorkspaceSkill {
  readonly name: string;
  readonly origin: SkillOrigin;
  readonly workspace: SkillWorkspaceLocation;
  readonly rawPath: string;
  readonly frontmatter?: ParsedSkillFrontmatter;
}

export interface SkillDiscoveryTarget {
  readonly projectId: ProjectId;
  readonly cwd: string;
  readonly directoryPath: string;
  readonly origin: SkillOrigin;
}

interface SkillByteSummary {
  readonly skillCount: number;
  readonly autoSkillCount: number;
  readonly autoDescBytes: number;
}

export interface SkillProviderByteSummary extends SkillByteSummary {
  readonly providerId: ProviderInstanceId;
  readonly typedSkillCount: number;
}

export interface SkillOriginByteSummary extends SkillByteSummary {
  readonly origin: SkillOrigin;
}

export interface SkillCatalogSummary {
  readonly totalAutoDescBytes: number;
  readonly byProvider: ReadonlyArray<SkillProviderByteSummary>;
  readonly byOrigin: ReadonlyArray<SkillOriginByteSummary>;
}

export interface SkillSupportingFile {
  readonly name: string;
  readonly relativePath: string;
  readonly skillRelativePath: string;
}

interface ActiveSkillDocument {
  readonly skill: SkillCatalogItem;
  readonly activeFilePath: string;
  readonly supportingFiles: ReadonlyArray<SkillSupportingFile>;
}

export type SkillDocumentState =
  | { readonly status: "idle" }
  | {
      readonly status: "metadata-only";
      readonly skill: SkillCatalogItem;
      readonly reason: "outside-known-workspaces";
    }
  | {
      readonly status: "loading";
      readonly skill: SkillCatalogItem;
      readonly activeFilePath: string;
      readonly supportingFiles?: ReadonlyArray<SkillSupportingFile>;
      readonly skillFrontmatter?: ParsedSkillFrontmatter;
    }
  | (ActiveSkillDocument & {
      readonly status: "ready";
      readonly contents: string;
      readonly truncated: boolean;
      readonly frontmatter: ParsedSkillFrontmatter;
      readonly skillFrontmatter?: ParsedSkillFrontmatter;
      readonly body: string;
    })
  | (ActiveSkillDocument & {
      readonly status: "error";
      readonly message: string;
      readonly skillFrontmatter?: ParsedSkillFrontmatter;
    });

export interface SkillWorkspaceIo {
  readonly listEntries: (
    input: ProjectListEntriesInput,
    signal?: AbortSignal,
  ) => Promise<ProjectListEntriesResult>;
  readonly readFile: (
    input: ProjectReadFileInput,
    signal?: AbortSignal,
  ) => Promise<ProjectReadFileResult>;
}
