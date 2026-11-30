package com.yonimeir.familyshopping;

import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String APP_LINK_HOST = "yonimeir.github.io";
    private static final String APP_LINK_PATH_PREFIX = "/family-shopping";

    private volatile String pendingQuickAction = null;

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

    private class WidgetJsBridge {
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
