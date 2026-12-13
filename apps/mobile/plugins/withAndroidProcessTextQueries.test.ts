import * as NodeModule from "node:module";
import { expect, it } from "vite-plus/test";

const require = NodeModule.createRequire(import.meta.url);
const { addProcessTextQueries } = require("./withAndroidProcessTextQueries.cjs") as {
  readonly addProcessTextQueries: (manifest: {
    queries?: Array<{
      intent?: Array<{
        action?: Array<{ $?: Record<string, string> }>;
        data?: Array<{ $?: Record<string, string> }>;
      }>;
      package?: Array<{ $?: Record<string, string> }>;
    }>;
  }) => unknown;
};

it("adds PROCESS_TEXT text/plain intent and FoldSplit package queries idempotently", () => {
  const manifest: Parameters<typeof addProcessTextQueries>[0] = {};
  addProcessTextQueries(manifest);
  addProcessTextQueries(manifest);

  expect(manifest.queries).toEqual([
    {
      intent: [
        {
          action: [{ $: { "android:name": "android.intent.action.PROCESS_TEXT" } }],
          data: [{ $: { "android:mimeType": "text/plain" } }],
        },
      ],
      package: [{ $: { "android:name": "com.martin.foldsplit" } }],
    },
  ]);
});
