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
import android.content.pm.PackageManager;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;
import java.lang.ref.WeakReference;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String APP_LINK_HOST = "yonimeir.github.io";
    private static final String APP_LINK_PATH_PREFIX = "/family-shopping";
    private static final String KEY_DARK_THEME = "dark_theme";
    private static final String GOOGLE_WEB_CLIENT_ID = "826189234717-uuu999n3r1d5vunghsacuqd9pji7igv6.apps.googleusercontent.com";

    private volatile String pendingQuickAction = null;
    private volatile String pendingVoiceTranscript = null;

    private static final int REQ_POST_NOTIFICATIONS = 4711;
    public static volatile boolean isForeground = false;
    private static WeakReference<MainActivity> liveInstance = new WeakReference<>(null);

    /** Called by EinKlumMessagingService when FCM rotates the token. */
    static void dispatchPushTokenIfAlive(String token) {
        MainActivity activity = liveInstance.get();
        if (activity != null) activity.deliverPushTokenToWeb(token);
    }

    private void deliverPushTokenToWeb(String token) {
        if (token == null || token.isEmpty()) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String safe = token.replaceAll("[^A-Za-z0-9:_\\-]", "");
        final String js = "if(typeof window.__einKlumPushToken==='function'){window.__einKlumPushToken('" + safe + "');}";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private void deliverGoogleSignInToWeb(String idToken, String error) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String tokenArg = idToken != null ? JSONObject.quote(idToken) : "null";
        final String errArg = error != null ? JSONObject.quote(error) : "null";
        final String js = "if(typeof window.__einKlumGoogleSignIn==='function'){window.__einKlumGoogleSignIn("
            + tokenArg + "," + errArg + ");}";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private void launchNativeGoogleSignIn() {
        try {
            GetSignInWithGoogleOption googleOption =
                new GetSignInWithGoogleOption.Builder(GOOGLE_WEB_CLIENT_ID).build();
            GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleOption)
                .build();
            CredentialManager credentialManager = CredentialManager.create(this);
            credentialManager.getCredentialAsync(
                this,
                request,
                null,
                ContextCompat.getMainExecutor(this),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(@NonNull GetCredentialResponse result) {
                        Credential credential = result.getCredential();
                        if (credential instanceof CustomCredential
                            && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                            try {
                                GoogleIdTokenCredential googleCred =
                                    GoogleIdTokenCredential.createFrom(credential.getData());
                                deliverGoogleSignInToWeb(googleCred.getIdToken(), null);
                            } catch (Exception e) {
                                deliverGoogleSignInToWeb(null, "PARSE_ERROR");
                            }
                        } else {
                            deliverGoogleSignInToWeb(null, "UNEXPECTED_CREDENTIAL");
                        }
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) {
                            deliverGoogleSignInToWeb(null, "CANCELLED");
                        } else if (e instanceof NoCredentialException) {
                            deliverGoogleSignInToWeb(null, "NO_CREDENTIAL");
                        } else {
                            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                            deliverGoogleSignInToWeb(null, msg);
                        }
                    }
                }
            );
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            deliverGoogleSignInToWeb(null, msg);
        }
    }

    private void deliverPushPermissionToWeb() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js = "if(typeof window.__einKlumPushPermission==='function'){window.__einKlumPushPermission('" + computePushPermissionStatus() + "');}";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private String computePushPermissionStatus() {
        boolean enabled = NotificationManagerCompat.from(this).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int state = ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS);
            if (state == PackageManager.PERMISSION_GRANTED && enabled) return "granted";
            if (state == PackageManager.PERMISSION_GRANTED) return "denied";
            SharedPreferences prefs = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE);
            boolean askedBefore = prefs.getBoolean("push_permission_asked", false);
            if (askedBefore && !ActivityCompat.shouldShowRequestPermissionRationale(this, android.Manifest.permission.POST_NOTIFICATIONS)) {
                return "denied";
            }
            return "prompt";
        }
        return enabled ? "granted" : "denied";
    }

    private void fetchAndDeliverPushToken() {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful() || task.getResult() == null) return;
                String token = task.getResult();
                getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
                    .edit().putString(EinKlumMessagingService.KEY_PUSH_TOKEN, token).apply();
                deliverPushTokenToWeb(token);
            });
        } catch (Exception ignored) {
            // Firebase not configured in this build.
        }
    }

    private void openAppNotificationSettings() {
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(intent);
        } catch (Exception ignored) {
            // No settings activity available.
        }
    }

    private void requestPushPermissionInternal() {
        String status = computePushPermissionStatus();
        if ("granted".equals(status)) {
            EinKlumMessagingService.ensureChannel(this);
            fetchAndDeliverPushToken();
            deliverPushPermissionToWeb();
            return;
        }
        if ("denied".equals(status)) {
            openAppNotificationSettings();
            return;
        }
        getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
            .edit().putBoolean("push_permission_asked", true).apply();
        ActivityCompat.requestPermissions(
            this,
            new String[] { android.Manifest.permission.POST_NOTIFICATIONS },
            REQ_POST_NOTIFICATIONS
        );
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_POST_NOTIFICATIONS) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            EinKlumMessagingService.ensureChannel(this);
            fetchAndDeliverPushToken();
        }
        deliverPushPermissionToWeb();
    }

    @Override
    public void onPause() {
        isForeground = false;
        super.onPause();
    }

    @Override
    public void onDestroy() {
        if (liveInstance.get() == this) liveInstance.clear();
        super.onDestroy();
    }

    @Override
    protected void load() {
        readPendingActionFromIntent(getIntent());
        readPendingTranscriptFromIntent(getIntent());
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        if (webView != null) {
            webView.addJavascriptInterface(new WidgetJsBridge(), "EinKlumWidget");
        }
        super.load();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean savedDark = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
            .getBoolean(KEY_DARK_THEME, false);
        applySystemBarTheme(savedDark);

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

        String transcript = readPendingTranscriptFromIntent(intent);
        if (transcript != null) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                String quoted = org.json.JSONObject.quote(transcript);
                String js = "(function(){if(typeof window.__einKlumVoiceTranscript==='function'){return Boolean(window.__einKlumVoiceTranscript(" + quoted + "));}return false;})()";
                runOnUiThread(() -> webView.evaluateJavascript(js, res -> {
                    if ("true".equals(res)) {
                        pendingVoiceTranscript = null;
                    }
                }));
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

    private String readPendingTranscriptFromIntent(Intent intent) {
        if (intent == null) return null;
        String text = intent.getStringExtra(QuickActionsWidgetProvider.EXTRA_VOICE_TRANSCRIPT);
        if (text != null && !text.trim().isEmpty()) {
            String clean = text.trim();
            pendingVoiceTranscript = clean;
            intent.removeExtra(QuickActionsWidgetProvider.EXTRA_VOICE_TRANSCRIPT);
            return clean;
        }
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            String shared = intent.getStringExtra(Intent.EXTRA_TEXT);
            String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            String combined = ((subject != null && !subject.trim().isEmpty() && (shared == null || !shared.contains(subject)))
                ? subject.trim() + " " : "") + (shared != null ? shared.trim() : "");
            combined = combined.trim();
            if (!combined.isEmpty()) {
                pendingVoiceTranscript = combined;
                intent.removeExtra(Intent.EXTRA_TEXT);
                intent.removeExtra(Intent.EXTRA_SUBJECT);
                return combined;
            }
        }
        return null;
    }

    private void applySystemBarTheme(boolean isDark) {
        getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_DARK_THEME, isDark)
            .apply();
        int barColor = ContextCompat.getColor(this, isDark ? R.color.dark_graphite : R.color.warm_paper);
        getWindow().setStatusBarColor(barColor);
        getWindow().setNavigationBarColor(barColor);
        View decor = getWindow().getDecorView();
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(getWindow(), decor);
        if (insets != null) {
            insets.setAppearanceLightStatusBars(!isDark);
            insets.setAppearanceLightNavigationBars(!isDark);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        isForeground = true;
        liveInstance = new WeakReference<>(this);
        // Returning from system notification settings: let the web UI refresh.
        deliverPushPermissionToWeb();
    }

    private class WidgetJsBridge {
        @JavascriptInterface
        public String getPushPermissionStatus() {
            return computePushPermissionStatus();
        }

        @JavascriptInterface
        public void startGoogleSignIn() {
            runOnUiThread(MainActivity.this::launchNativeGoogleSignIn);
        }

        @JavascriptInterface
        public void requestPushPermission() {
            runOnUiThread(MainActivity.this::requestPushPermissionInternal);
        }

        @JavascriptInterface
        public String getPushToken() {
            String cached = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
                .getString(EinKlumMessagingService.KEY_PUSH_TOKEN, "");
            if ("granted".equals(computePushPermissionStatus())) {
                runOnUiThread(MainActivity.this::fetchAndDeliverPushToken);
            }
            return cached != null ? cached : "";
        }

        @JavascriptInterface
        public void clearUnreadBadge() {
            SharedPreferences prefs = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE);
            prefs.edit().putInt(QuickActionsWidgetProvider.KEY_UNREAD, 0).apply();
            runOnUiThread(() -> {
                NotificationManagerCompat.from(MainActivity.this).cancelAll();
                QuickActionsWidgetProvider.updateAll(MainActivity.this);
            });
        }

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
        public void setSystemBarTheme(boolean isDark) {
            runOnUiThread(() -> applySystemBarTheme(isDark));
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
        public String consumePendingVoiceTranscript() {
            String text = pendingVoiceTranscript;
            pendingVoiceTranscript = null;
            return text != null ? text : "";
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
