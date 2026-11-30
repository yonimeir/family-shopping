package com.yonimeir.familyshopping;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Receives data-only FCM messages sent by the Ein Klum push worker.
 * Data-only payloads guarantee onMessageReceived runs even when the app is
 * killed, so we can refresh the home-screen widget AND post our own notification.
 */
public class EinKlumMessagingService extends FirebaseMessagingService {

    public static final String CHANNEL_ID = "ein_klum_alerts";
    public static final String KEY_PUSH_TOKEN = "push_token";

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.push_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(context.getString(R.string.push_channel_description));
        channel.enableVibration(true);
        nm.createNotificationChannel(channel);
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE)
            .edit().putString(KEY_PUSH_TOKEN, token).apply();
        MainActivity.dispatchPushTokenIfAlive(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        super.onMessageReceived(message);
        Map<String, String> data = message.getData();
        if (data == null || data.isEmpty()) return;

        String type = data.get("type");
        SharedPreferences prefs = getSharedPreferences(QuickActionsWidgetProvider.PREFS_NAME, MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        if ("chat".equals(type) && !MainActivity.isForeground) {
            int unread = prefs.getInt(QuickActionsWidgetProvider.KEY_UNREAD, 0);
            editor.putInt(QuickActionsWidgetProvider.KEY_UNREAD, unread + 1);
        } else if ("shopper_enter".equals(type)) {
            editor.putBoolean(QuickActionsWidgetProvider.KEY_SHOPPER, true);
        } else if ("checkout".equals(type) || "shopper_exit".equals(type)) {
            editor.putBoolean(QuickActionsWidgetProvider.KEY_SHOPPER, false);
        }
        editor.apply();
        QuickActionsWidgetProvider.updateAll(this);

        if (MainActivity.isForeground) return;

        String title = data.get("title");
        String body = data.get("body");
        if (title == null || title.isEmpty()) return;
        postNotification(type, title, body != null ? body : "");
    }

    private void postNotification(String type, String title, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        ensureChannel(this);

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if ("chat".equals(type)) {
            open.putExtra(QuickActionsWidgetProvider.EXTRA_QUICK_ACTION, QuickActionsWidgetProvider.ACTION_CHAT);
        }
        int requestCode = "chat".equals(type) ? 7101 : 7102;
        PendingIntent pi = PendingIntent.getActivity(
            this, requestCode, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_widget_chat)
            .setColor(ContextCompat.getColor(this, R.color.forest_emerald))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory("chat".equals(type) ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .setContentIntent(pi);

        // One notification slot per type so bursts collapse instead of stacking.
        int notificationId = type != null ? (7000 + Math.abs(type.hashCode() % 900)) : 7999;
        try {
            NotificationManagerCompat.from(this).notify(notificationId, builder.build());
        } catch (SecurityException ignored) {
            // Permission revoked between check and notify.
        }
    }
}
