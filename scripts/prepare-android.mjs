import fs from 'node:fs';
import path from 'node:path';
import { renderIconPng } from './generate-icons.mjs';

const ROOT = process.cwd();
const ANDROID_DIR = path.join(ROOT, 'android');
const APP_MAIN = path.join(ANDROID_DIR, 'app', 'src', 'main');
const RES_DIR = path.join(APP_MAIN, 'res');
const PACKAGE_ID = 'id.takhtabenih.sandbox';
const PACKAGE_PATH = PACKAGE_ID.replaceAll('.', path.sep);
const APP_NAME = 'Takhta Benih';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function patchAndroidManifest() {
  const manifestPath = path.join(APP_MAIN, 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml tidak ditemukan di ${manifestPath}. Jalankan "npx cap add android" dulu.`);
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');

  // Ensure hardwareAccelerated & secure defaults on <application>
  if (/android:hardwareAccelerated=/.test(xml)) {
    xml = xml.replace(/<application([^>]*?)android:hardwareAccelerated="[^"]*"/, '<application$1android:hardwareAccelerated="true"');
  } else {
    xml = xml.replace('<application', '<application\n        android:hardwareAccelerated="true"');
  }

  if (/android:usesCleartextTraffic=/.test(xml)) {
    xml = xml.replace(/android:usesCleartextTraffic="[^"]*"/g, 'android:usesCleartextTraffic="false"');
  } else {
    xml = xml.replace('<application', '<application\n        android:usesCleartextTraffic="false"');
  }

  // Ensure MainActivity has landscape lock, hardware acceleration, and full configChanges
  const activityRegex = /<activity\b([\s\S]*?)android:name="[^"]*MainActivity"([\s\S]*?)>/;
  const match = xml.match(activityRegex);
  if (match) {
    let tag = match[0];
    const attrs = {
      'android:screenOrientation': 'sensorLandscape',
      'android:hardwareAccelerated': 'true',
      'android:launchMode': 'singleTask',
      'android:windowSoftInputMode': 'adjustResize',
      'android:configChanges': 'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation',
    };
    for (const [k, v] of Object.entries(attrs)) {
      const re = new RegExp(`${k}="[^"]*"`);
      if (re.test(tag)) {
        tag = tag.replace(re, `${k}="${v}"`);
      } else {
        tag = tag.replace('<activity', `<activity\n            ${k}="${v}"`);
      }
    }
    xml = xml.replace(match[0], tag);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml (hardwareAccelerated, sensorLandscape, configChanges)');
}

function writeMainActivity() {
  const javaDir = path.join(APP_MAIN, 'java', PACKAGE_PATH);
  ensureDir(javaDir);
  const javaContent = `package ${PACKAGE_ID};

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);

            // Allow rendering cleanly behind camera notch/cutout (CSS safe-area-inset handles padding)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(lp);
            }
        }

        enableImmersiveFullscreen();
        configureWebView();
        registerBackButtonBridge();
    }

    @Override
    public void onResume() {
        super.onResume();
        enableImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveFullscreen();
        }
    }

    private void enableImmersiveFullscreen() {
        Window window = getWindow();
        if (window == null) return;
        WindowCompat.setDecorFitsSystemWindows(window, false);
        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void configureWebView() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        // Enforce hardware GPU rendering layer for crisp 60fps Canvas
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setBackgroundColor(Color.parseColor("#26536b"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        // Prevent Android system font-scale from overflowing game HUD buttons
        settings.setTextZoom(100);
    }

    private void registerBackButtonBridge() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('takhta:back'));",
                            null
                        )
                    );
                }
            }
        });
    }
}
`;
  fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), javaContent, 'utf8');
  console.log('Wrote MainActivity.java (immersive fullscreen, GPU layer, cutout edge, back-button bridge)');
}

function writeStylesAndStrings() {
  const valuesDir = path.join(RES_DIR, 'values');
  ensureDir(valuesDir);

  const colorsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#2b3c2c</color>
    <color name="colorPrimaryDark">#1c291d</color>
    <color name="colorAccent">#d49626</color>
    <color name="ic_launcher_background">#2b3c2c</color>
    <color name="window_bg">#26536b</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'colors.xml'), colorsXml, 'utf8');

  const stylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">@color/window_bg</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowContentOverlay">@null</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="AppTheme.NoActionBar">
        <item name="android:windowBackground">@color/colorPrimary</item>
    </style>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'styles.xml'), stylesXml, 'utf8');

  const stringsXml = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">${APP_NAME}</string>
    <string name="title_activity_main">${APP_NAME}</string>
    <string name="package_name">${PACKAGE_ID}</string>
    <string name="custom_url_scheme">${PACKAGE_ID}</string>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'strings.xml'), stringsXml, 'utf8');
  console.log('Updated colors.xml, styles.xml, strings.xml');
}

function writeMipmapIcons() {
  const densities = [
    { dir: 'mipmap-mdpi', icon: 48, fg: 108 },
    { dir: 'mipmap-hdpi', icon: 72, fg: 162 },
    { dir: 'mipmap-xhdpi', icon: 96, fg: 216 },
    { dir: 'mipmap-xxhdpi', icon: 144, fg: 324 },
    { dir: 'mipmap-xxxhdpi', icon: 192, fg: 432 },
  ];

  for (const d of densities) {
    const out = path.join(RES_DIR, d.dir);
    ensureDir(out);
    fs.writeFileSync(path.join(out, 'ic_launcher.png'), renderIconPng(d.icon, 'rounded'));
    fs.writeFileSync(path.join(out, 'ic_launcher_round.png'), renderIconPng(d.icon, 'circle'));
    fs.writeFileSync(path.join(out, 'ic_launcher_foreground.png'), renderIconPng(d.fg, 'foreground'));
  }

  const duplicateBgDrawable = path.join(RES_DIR, 'drawable', 'ic_launcher_background.xml');
  const duplicateBgValues = path.join(RES_DIR, 'values', 'ic_launcher_background.xml');
  if (fs.existsSync(duplicateBgDrawable)) fs.unlinkSync(duplicateBgDrawable);
  if (fs.existsSync(duplicateBgValues)) fs.unlinkSync(duplicateBgValues);

  const anyDpiDir = path.join(RES_DIR, 'mipmap-anydpi-v26');
  ensureDir(anyDpiDir);
  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');
  console.log('Generated Android mipmap & adaptive launcher icons');
}

function patchAppGradle() {
  const gradlePath = path.join(ANDROID_DIR, 'app', 'build.gradle');
  if (!fs.existsSync(gradlePath)) return;
  let gradle = fs.readFileSync(gradlePath, 'utf8');

  // Support optional release signing via environment variables in GitHub Actions
  if (!gradle.includes('ANDROID_KEYSTORE_PATH')) {
    const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath && file(ksPath).exists()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

`;
    // Update buildTypes.release first before prepending signingConfigs to avoid matching signingConfigs.release
    gradle = gradle.replace(
      /buildTypes\s*\{([\s\S]*?)release\s*\{([\s\S]*?)minifyEnabled\s+\w+/,
      (m, beforeRelease, inner) =>
        `buildTypes {${beforeRelease}release {${inner}minifyEnabled false\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`,
    );
    gradle = gradle.replace(/buildTypes\s*\{/, `${signingBlock}    buildTypes {`);
  }

  // Allow CI to pass dynamic versionCode / versionName
  if (process.env.ANDROID_VERSION_CODE) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${Number(process.env.ANDROID_VERSION_CODE) || 1}`);
  }
  if (process.env.ANDROID_VERSION_NAME) {
    gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${process.env.ANDROID_VERSION_NAME}"`);
  }

  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log('Patched android/app/build.gradle (optional release signing & versioning)');
}

function main() {
  if (!fs.existsSync(ANDROID_DIR)) {
    throw new Error('Folder android/ belum ada. Jalankan "npx cap add android" terlebih dahulu.');
  }
  patchAndroidManifest();
  writeMainActivity();
  writeStylesAndStrings();
  writeMipmapIcons();
  patchAppGradle();
  console.log('Android APK project preparation complete.');
}

main();
