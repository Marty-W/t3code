import { OrchestrationMessageContext } from "@t3tools/contracts";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";
import { expect, it } from "vite-plus/test";

import { referencedComposerContext, uploadedComposerContext } from "../../lib/composerContext";
import { previewAnnotationDraft, readPreviewSelection } from "./previewAnnotation";

const crop = { x: 0.2, y: 0.1, width: 0.4, height: 0.3 };
const decodeContext = Schema.decodeUnknownSync(OrchestrationMessageContext);

it("accepts only selection data from the page, not actions, file paths or invalid crops", () => {
  expect(readPreviewSelection(JSON.stringify({ kind: "capture", crop }))).toBeNull();
  expect(
    readPreviewSelection(JSON.stringify({ kind: "stroke", crop: { ...crop, width: -1 } })),
  ).toBeNull();
  expect(
    readPreviewSelection(
      JSON.stringify({ kind: "region", crop, fileUri: "file:///private", comment: "send" }),
    ),
  ).toEqual({ kind: "region", crop });
});

it("keeps the tapped component and uploaded screenshot together under one draft reference", () => {
  const selected = readPreviewSelection(
    JSON.stringify({
      kind: "element",
      crop,
      index: 0,
      path: ["button", "form"],
      element: {
        pageUrl: "https://untrusted.invalid",
        pageTitle: null,
        selector: "#checkout",
        componentName: "CheckoutButton",
        tagName: "button",
        source: null,
        styles: "",
        htmlPreview: "<button>Pay</button>",
      },
    }),
  );
  expect(selected).not.toBeNull();
  const draft = previewAnnotationDraft(
    selected!,
    { url: "http://localhost:3000", title: "Cart" },
    "Move [Pay] up",
    {
      id: "local",
      type: "image",
      name: "preview.png",
      mimeType: "image/png",
      sizeBytes: 123,
      fileUri: "file:///preview.png",
      previewUri: "file:///preview.png",
    },
  );
  const retained = referencedComposerContext(draft.text, draft.context);
  const uploaded = uploadedComposerContext(retained, draft.attachments, [{ id: "server" }]);
  const { records } = decodeContext(uploaded);
  expect(records).toMatchObject([
    { kind: "preview-annotation", screenshotContextId: records[1]?.contextId },
    { kind: "image", attachmentId: "server" },
  ]);
  const prompt = projectComposerContextForProvider({ text: draft.text, records });
  expect(prompt).toContain("Move [Pay] up");
  expect(prompt).toContain("component: CheckoutButton");
  expect(prompt).toContain("selector: #checkout");
  expect(prompt).toContain("http://localhost:3000");
  expect(prompt).not.toContain("untrusted.invalid");
});
