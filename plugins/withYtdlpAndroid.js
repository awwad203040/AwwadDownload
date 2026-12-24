const fs = require("node:fs");
const path = require("node:path");
const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} = require("@expo/config-plugins");

/**
 * Configure AndroidManifest.xml, gradle.properties, and app/build.gradle for on-device yt-dlp + FFmpeg:
 * - Enable expo.useLegacyPackaging=true so bundled Python/FFmpeg zip-so payloads extract to nativeLibraryDir
 *   (AGP 9 manages android:extractNativeLibs automatically when useLegacyPackaging is set)
 * - Set android:requestLegacyExternalStorage="true" for Android 10 downloads
 * - Configure a persistent release keystore with APK Signature Schemes v1, v2, and v3
 */
function withYtdlpAndroid(config) {
  config = withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    if (app.$ && "android:extractNativeLibs" in app.$) {
      delete app.$["android:extractNativeLibs"];
    }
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

  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const sourceKeystore = path.join(__dirname, "awwad-release.keystore");
      const targetKeystore = path.join(
        mod.modRequest.platformProjectRoot,
        "app",
        "awwad-release.keystore",
      );
      if (fs.existsSync(sourceKeystore)) {
        fs.copyFileSync(sourceKeystore, targetKeystore);
      }
      return mod;
    },
  ]);

  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;

    const releaseSigningBlock = `        release {
            storeFile file('awwad-release.keystore')
            storePassword 'awwad-download-keystore'
            keyAlias 'awwad-release'
            keyPassword 'awwad-download-keystore'
            enableV1Signing true
            enableV2Signing true
            enableV3Signing true
            enableV4Signing false
        }`;

    if (!contents.includes("awwad-release.keystore")) {
      contents = contents.replace(
        /(signingConfigs\s*\{\s*\n\s*debug\s*\{[\s\S]*?\n\s*\})/,
        `$1\n${releaseSigningBlock}`,
      );
    }

    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[\s\S]*?signingConfig\s+)signingConfigs\.debug/,
      "$1signingConfigs.release",
    );

    mod.modResults.contents = contents;
    return mod;
  });

  return config;
}

module.exports = withYtdlpAndroid;
