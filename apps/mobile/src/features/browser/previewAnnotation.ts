import {
  COMPOSER_CONTEXT_PAGE_TITLE_MAX_CHARS,
  COMPOSER_CONTEXT_PAGE_URL_MAX_CHARS,
  ElementContextDetails,
  type ImageContextRecord,
  type PreviewAnnotationContextRecord,
} from "@t3tools/contracts";
import {
  formatComposerContextReference,
  sanitizeComposerContextLabel,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import type { DraftComposerImageAttachment } from "../../lib/composerImages";
import { withoutPreviewAssetToken } from "../../../../desktop/src/preview/PreviewAssetUrl";

const fraction = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
const dimension = fraction.check(Schema.isGreaterThan(0));
const crop = Schema.Struct({ x: fraction, y: fraction, width: dimension, height: dimension });
const selection = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("element"),
    crop,
    element: ElementContextDetails,
    path: Schema.Array(Schema.String.check(Schema.isMaxLength(80))).check(Schema.isMaxLength(64)),
    index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  Schema.Struct({ kind: Schema.Literal("region"), crop }),
  Schema.Struct({ kind: Schema.Literal("stroke"), crop }),
]);
export type PreviewSelection = typeof selection.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(selection));

export function readPreviewSelection(payload: string): PreviewSelection | null {
  if (payload.length > 65536) return null;
  const result = decode(payload);
  if (result._tag === "None") return null;
  const value = result.value;
  if (value.kind === "element" && value.index >= value.path.length) return null;
  return value;
}

export function previewAnnotationDraft(
  selected: PreviewSelection,
  page: { url: string; title: string },
  comment: string,
  attachment: DraftComposerImageAttachment,
) {
  const { id, name, sizeBytes, mimeType } = attachment;
  const image: ImageContextRecord = {
    version: 1,
    kind: "image",
    contextId: toKindScopedComposerContextId("image", id),
    attachmentId: id,
    label: name,
    name,
    sizeBytes,
    mimeType,
  };
  const pageUrl = withoutPreviewAssetToken(page.url, new URL(page.url).origin).slice(
    0,
    COMPOSER_CONTEXT_PAGE_URL_MAX_CHARS,
  );
  const pageTitle = page.title.slice(0, COMPOSER_CONTEXT_PAGE_TITLE_MAX_CHARS) || null;
  const targetSummary =
    selected.kind === "element"
      ? selected.element.componentName || selected.element.selector || selected.element.tagName
      : selected.kind;
  const record: PreviewAnnotationContextRecord = {
    version: 1,
    kind: "preview-annotation",
    contextId: toKindScopedComposerContextId("preview-annotation", id),
    annotationId: id,
    label: sanitizeComposerContextLabel(comment, "preview-annotation"),
    pageUrl,
    pageTitle,
    comment: comment.trim(),
    targetSummary,
    styleChanges: [],
    ...(selected.kind === "element"
      ? { elements: [{ ...selected.element, pageUrl, pageTitle }], elementIds: [id] }
      : selected.kind === "region"
        ? { regionCount: 1 }
        : { strokeCount: 1 }),
    screenshotContextId: image.contextId,
  };
  return {
    text: formatComposerContextReference(record),
    context: { version: 1 as const, records: [record, image] },
    attachments: [attachment],
  };
}
