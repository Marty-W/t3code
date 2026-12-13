const { withAndroidManifest } = require("expo/config-plugins");

const PROCESS_TEXT_ACTION = "android.intent.action.PROCESS_TEXT";
const PROCESS_TEXT_MIME_TYPE = "text/plain";
const FOLDSPLIT_PACKAGE = "com.martin.foldsplit";

function hasProcessTextIntent(queries) {
  return (queries.intent ?? []).some((intent) => {
    const hasAction = (intent.action ?? []).some(
      (action) => action.$?.["android:name"] === PROCESS_TEXT_ACTION,
    );
    const hasPlainText = (intent.data ?? []).some(
      (data) => data.$?.["android:mimeType"] === PROCESS_TEXT_MIME_TYPE,
    );
    return hasAction && hasPlainText;
  });
}

function hasPackageQuery(queries, packageName) {
  return (queries.package ?? []).some((pkg) => pkg.$?.["android:name"] === packageName);
}

function addProcessTextQueries(manifest) {
  manifest.queries ??= [{}];
  if (manifest.queries.length === 0) {
    manifest.queries.push({});
  }
  const queries = manifest.queries[0];

  if (!hasProcessTextIntent(queries)) {
    queries.intent ??= [];
    queries.intent.push({
      action: [{ $: { "android:name": PROCESS_TEXT_ACTION } }],
      data: [{ $: { "android:mimeType": PROCESS_TEXT_MIME_TYPE } }],
    });
  }

  if (!hasPackageQuery(queries, FOLDSPLIT_PACKAGE)) {
    queries.package ??= [];
    queries.package.push({
      $: { "android:name": FOLDSPLIT_PACKAGE },
    });
  }

  return manifest;
}

module.exports = function withAndroidProcessTextQueries(config) {
  return withAndroidManifest(config, (nextConfig) => {
    addProcessTextQueries(nextConfig.modResults.manifest);
    return nextConfig;
  });
};

module.exports.addProcessTextQueries = addProcessTextQueries;
