package com.yonimeir.familyshopping;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {

    private static final String APP_LINK_HOST = "yonimeir.github.io";
    private static final String APP_LINK_PATH_PREFIX = "/family-shopping";
    private static final String ALLOWED_UPDATE_PREFIX = "https://github.com/yonimeir/family-shopping/releases/";

    private volatile String pendingQuickAction = null;
    private volatile String pendingUpdateUrl = null;
    private volatile boolean updateDownloading = false;

    @Override
    protected void load() {
        readPendingActionFromIntent(getIntent());
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView != null) {
            webView.addJavascriptInterface(new WidgetJsBridge(), "EinKlumWidget");
        }
        super.load();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyWarmPaperSystemBars();

        WebView mainWebView = getBridge() != null ? getBridge().getWebView() : null;
        if (mainWebView != null) {
            mainWebView.getSettings().setMediaPlaybackRequiresUserGesture(false);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                ViewCompat.setOnApplyWindowInsetsListener(mainWebView, (v, windowInsets) -> {
                    Insets sysBars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
                    mlp.leftMargin = sysBars.left;
                    mlp.rightMargin = sysBars.right;
                    mlp.topMargin = sysBars.top;
                    mlp.bottomMargin = Math.max(sysBars.bottom, ime.bottom);
                    v.setLayoutParams(mlp);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(mainWebView);
            }
        }

        OnBackPressedCallback backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){return Boolean(window.__einKlumBack && window.__einKlumBack());})()",
                    value -> runOnUiThread(() -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    })
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);

        Uri deepLink = extractAllowedDeepLink(intent);
        if (deepLink != null) {
            intent.setData(null);
            boolean hasParams = deepLink.getEncodedQuery() != null || deepLink.getEncodedFragment() != null;
            if (hasParams) {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    final String targetUrl = deepLink.toString();
                    runOnUiThread(() -> webView.loadUrl(targetUrl));
                }
            }
            return;
        }

        String action = readPendingActionFromIntent(intent);
        if (action == null) return;

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;

        String js = "(function(){if(typeof window.__einKlumAction==='function'){window.__einKlumAction('" + action + "');return true;}return false;})()";
        runOnUiThread(() -> webView.evaluateJavascript(js, res -> {
            if ("true".equals(res)) {
                pendingQuickAction = null;
            }
        }));
    }

    private Uri extractAllowedDeepLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri uri = intent.getData();
        if (uri == null) return null;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return null;
        if (!APP_LINK_HOST.equalsIgnoreCase(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || !path.startsWith(APP_LINK_PATH_PREFIX)) return null;
        return uri;
    }

    private String readPendingActionFromIntent(Intent intent) {
        if (intent == null) return null;
        String action = intent.getStringExtra(QuickActionsWidgetProvider.EXTRA_QUICK_ACTION);
        if (QuickActionsWidgetProvider.ACTION_VOICE.equals(action) || QuickActionsWidgetProvider.ACTION_CHAT.equals(action)) {
            pendingQuickAction = action;
            return action;
        }
        return null;
    }

    private void applyWarmPaperSystemBars() {
        int warmPaper = ContextCompat.getColor(this, R.color.warm_paper);
        getWindow().setStatusBarColor(warmPaper);
        getWindow().setNavigationBarColor(warmPaper);
        View decor = getWindow().getDecorView();
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(getWindow(), decor);
        insets.setAppearanceLightStatusBars(true);
        insets.setAppearanceLightNavigationBars(true);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pendingUpdateUrl != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls())) {
            String url = pendingUpdateUrl;
            pendingUpdateUrl = null;
            startApkDownloadAndInstall(url);
        }
    }

    private void notifyUpdateState(String state, int progress) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js = "if(typeof window.__einKlumUpdateState==='function'){window.__einKlumUpdateState('" + state + "'," + progress + ");}";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private void startApkDownloadAndInstall(final String downloadUrl) {
        if (downloadUrl == null || !downloadUrl.startsWith(ALLOWED_UPDATE_PREFIX)) {
            notifyUpdateState("error", 0);
            return;
        }
        if (updateDownloading) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            pendingUpdateUrl = downloadUrl;
            notifyUpdateState("permission_needed", 0);
            Intent settingsIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getPackageName())
            );
            startActivity(settingsIntent);
            return;
        }

        updateDownloading = true;
        notifyUpdateState("downloading", 0);

        new Thread(() -> {
            File apkFile = new File(getCacheDir(), "ein-klum-update.apk");
            HttpURLConnection conn = null;
            try {
                String currentUrl = downloadUrl;
                for (int i = 0; i < 6; i++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestProperty("User-Agent", "EinKlumAndroid/" + Build.VERSION.SDK_INT);
                    int status = conn.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_PERM
                        || status == HttpURLConnection.HTTP_MOVED_TEMP
                        || status == HttpURLConnection.HTTP_SEE_OTHER
                        || status == 307
                        || status == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.isEmpty()) {
                            throw new IOException("Empty redirect location");
                        }
                        URL nextUrl = new URL(url, loc);
                        if (!"https".equalsIgnoreCase(nextUrl.getProtocol())) {
                            throw new IOException("Disallowed redirect protocol");
                        }
                        currentUrl = nextUrl.toString();
                        continue;
                    }
                    if (status < 200 || status >= 300) {
                        throw new IOException("HTTP " + status);
                    }
                    break;
                }
                if (conn == null) {
                    throw new IOException("Too many redirects");
                }

                long total = conn.getContentLengthLong();
                if (total <= 0) {
                    notifyUpdateState("downloading", -1);
                }

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apkFile, false)) {
                    byte[] buf = new byte[16384];
                    long readTotal = 0;
                    int lastPct = 0;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        readTotal += n;
                        if (total > 0) {
                            int pct = (int) Math.min(99, (readTotal * 100L) / total);
                            if (pct - lastPct >= 5) {
                                lastPct = pct;
                                notifyUpdateState("downloading", pct);
                            }
                        }
                    }
                    out.flush();
                }

                if (apkFile.length() < 100_000L) {
                    throw new IOException("Downloaded file too small");
                }
                byte[] magic = new byte[2];
                try (FileInputStream fis = new FileInputStream(apkFile)) {
                    if (fis.read(magic) != 2 || magic[0] != 0x50 || magic[1] != 0x4B) {
                        throw new IOException("Invalid APK signature");
                    }
                }

                Uri apkUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                notifyUpdateState("ready", 100);
                runOnUiThread(() -> startActivity(installIntent));
            } catch (Exception ex) {
                apkFile.delete();
                notifyUpdateState("error", 0);
            } finally {
                if (conn != null) conn.disconnect();
                updateDownloading = false;
            }
        }, "EinKlumUpdateThread").start();
    }

    private class WidgetJsBridge {
        @JavascriptInterface
        public int getAppVersionCode() {
            try {
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                return (int) PackageInfoCompat.getLongVersionCode(pInfo);
            } catch (Exception e) {
                return 0;
            }
        }

        @JavascriptInterface
        public String getAppVersionName() {
            try {
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pInfo.versionName != null ? pInfo.versionName : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void startAppUpdate(String downloadUrl) {
            runOnUiThread(() -> startApkDownloadAndInstall(downloadUrl));
        }
        @JavascriptInterface
        public void setUnreadCount(int count) {
            int cleanCount = Math.max(0, count);
            SharedPreferences prefs = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putInt(QuickActionsWidgetProvider.KEY_UNREAD, cleanCount).apply();
            runOnUiThread(() -> QuickActionsWidgetProvider.updateAll(MainActivity.this));
        }

        @JavascriptInterface
        public void setShopperActive(boolean active) {
            SharedPreferences prefs = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putBoolean(QuickActionsWidgetProvider.KEY_SHOPPER, active).apply();
            runOnUiThread(() -> QuickActionsWidgetProvider.updateAll(MainActivity.this));
        }

        @JavascriptInterface
        public String consumePendingAction() {
            String action = pendingQuickAction;
            pendingQuickAction = null;
            return action != null ? action : "";
        }

        @JavascriptInterface
        public void playAlertSound() {
            runOnUiThread(() -> {
                try {
                    AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                    if (am != null && am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) {
                        return;
                    }
                    Uri notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                    if (notification != null) {
                        Ringtone r = RingtoneManager.getRingtone(getApplicationContext(), notification);
                        if (r != null) {
                            r.play();
                            return;
                        }
                    }
                } catch (Exception ignored) {
                    // Fallback to ToneGenerator below
                }
                try {
                    ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 85);
                    tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 220);
                    new Handler(Looper.getMainLooper()).postDelayed(tone::release, 350);
                } catch (Exception ignored) {
                    // Audio unavailable
                }
            });
        }
    }
}
