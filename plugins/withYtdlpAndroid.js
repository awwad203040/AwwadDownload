const {
  AndroidConfig,
  withAndroidManifest,
  withGradleProperties,
} = require("@expo/config-plugins");

/**
 * Configure AndroidManifest.xml and gradle.properties for on-device yt-dlp + FFmpeg:
 * - Set android:extractNativeLibs="true" and android:requestLegacyExternalStorage="true"
 * - Set expo.useLegacyPackaging=true so bundled Python/FFmpeg zip-so payloads extract cleanly
 */
function withYtdlpAndroid(config) {
  config = withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    app.$["android:extractNativeLibs"] = "true";
    app.$["android:requestLegacyExternalStorage"] = "true";
    return mod;
  });

  config = withGradleProperties(config, (mod) => {
    const existing = mod.modResults.find(
      (item) => item.type === "property" && item.key === "expo.useLegacyPackaging",
    );
    if (existing) {
      existing.value = "true";
    } else {
      mod.modResults.push({
        type: "property",
        key: "expo.useLegacyPackaging",
        value: "true",
      });
    }
    return mod;
  });

  return config;
}

module.exports = withYtdlpAndroid;
