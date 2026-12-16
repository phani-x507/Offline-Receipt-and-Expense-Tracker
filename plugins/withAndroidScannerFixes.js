const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const CAMERA_PERMISSION = 'android.permission.CAMERA';
const R8_MARKER = '// receipt-tracker-mlkit-r8-keep';

/**
 * The Google Play Services ML Kit Document Scanner wires its internal
 * components in part reflectively. When release builds run R8 minification
 * (android.enableMinifyInReleaseBuilds=true), R8 can break that discovery and
 * GmsDocumentScanning.getClient() throws a NullPointerException inside
 * GmsDocumentScannerImpl. Keep the ML Kit classes intact in release builds.
 *
 * Also declares CAMERA explicitly (the library's Expo config plugin only
 * updates iOS Info.plist), so the JS runtime permission request in
 * app/scan.tsx can show the Android camera prompt.
 */
const MLKIT_R8_RULES = `
${R8_MARKER}
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_document_scanner.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_common.** { *; }
-keep class com.google.firebase.components.** { *; }
`;

function withCameraPermission(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    if (!Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = [];
    }
    const exists = manifest['uses-permission'].some(
      (entry) => entry.$ && entry.$['android:name'] === CAMERA_PERMISSION,
    );
    if (!exists) {
      manifest['uses-permission'].push({
        $: { 'android:name': CAMERA_PERMISSION },
      });
    }
    return config;
  });
}

function withMlKitKeepRules(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.platformProjectRoot;
      const file = path.join(projectRoot, 'app', 'proguard-rules.pro');
      const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!existing.includes(R8_MARKER)) {
        const separator = existing.endsWith('\n') ? '' : '\n';
        fs.writeFileSync(file, `${existing}${separator}${MLKIT_R8_RULES}`);
      }
      return config;
    },
  ]);
}

module.exports = function withAndroidScannerFixes(config) {
  config = withCameraPermission(config);
  config = withMlKitKeepRules(config);
  return config;
};
