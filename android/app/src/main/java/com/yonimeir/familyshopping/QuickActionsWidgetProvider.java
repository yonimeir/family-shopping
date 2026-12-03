package com.yonimeir.familyshopping;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.content.ContextCompat;

public class QuickActionsWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "ein_klum_widget";
    public static final String KEY_UNREAD = "unread_count";
    public static final String KEY_SHOPPER = "shopper_active";
    public static final String EXTRA_QUICK_ACTION = "ein_klum_quick_action";
    public static final String EXTRA_VOICE_TRANSCRIPT = "ein_klum_voice_transcript";
    public static final String ACTION_VOICE = "voice";
    public static final String ACTION_CHAT = "chat";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName provider = new ComponentName(context, QuickActionsWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(provider);
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            updateWidget(context, manager, id);
        }
    }

    private static void updateWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        int unread = Math.max(0, prefs.getInt(KEY_UNREAD, 0));
        boolean shopperActive = prefs.getBoolean(KEY_SHOPPER, false);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_actions);
        views.setOnClickPendingIntent(R.id.widget_header_row, buildOpenAppPendingIntent(context, 100));
        views.setOnClickPendingIntent(R.id.widget_btn_voice, buildVoiceOverlayPendingIntent(context, 101));
        views.setOnClickPendingIntent(R.id.widget_btn_chat, buildActionPendingIntent(context, ACTION_CHAT, 102));

        // Top header bar state: Supermarket presence > Unread pill > Default warm amber dot
        if (shopperActive) {
            views.setInt(R.id.widget_header_row, "setBackgroundResource", R.drawable.widget_header_super_bg);
            views.setViewVisibility(R.id.widget_header_super_pill, View.VISIBLE);
            views.setViewVisibility(R.id.widget_header_unread_pill, View.GONE);
            views.setViewVisibility(R.id.widget_header_amber_dot, View.GONE);
        } else if (unread > 0) {
            views.setInt(R.id.widget_header_row, "setBackgroundResource", android.R.color.transparent);
            views.setViewVisibility(R.id.widget_header_super_pill, View.GONE);
            views.setViewVisibility(R.id.widget_header_amber_dot, View.GONE);
            views.setViewVisibility(R.id.widget_header_unread_pill, View.VISIBLE);
            String unreadLabel = unread == 1
                ? context.getString(R.string.widget_status_unread_one)
                : (unread > 9
                    ? context.getString(R.string.widget_status_unread_plus)
                    : context.getString(R.string.widget_status_unread_many, unread));
            views.setTextViewText(R.id.widget_header_unread_pill, unreadLabel);
        } else {
            views.setInt(R.id.widget_header_row, "setBackgroundResource", android.R.color.transparent);
            views.setViewVisibility(R.id.widget_header_super_pill, View.GONE);
            views.setViewVisibility(R.id.widget_header_unread_pill, View.GONE);
            views.setViewVisibility(R.id.widget_header_amber_dot, View.VISIBLE);
        }

        // Chat button surface, icon, and badge
        if (unread > 0) {
            views.setInt(R.id.widget_btn_chat, "setBackgroundResource", R.drawable.widget_btn_chat_unread_bg);
            views.setImageViewResource(R.id.widget_chat_icon, R.drawable.ic_widget_chat_alert);
            views.setTextColor(R.id.widget_chat_label, ContextCompat.getColor(context, R.color.terracotta));
            views.setViewVisibility(R.id.widget_chat_badge, View.VISIBLE);
            views.setTextViewText(R.id.widget_chat_badge, unread > 9 ? "9+" : String.valueOf(unread));
            views.setViewVisibility(R.id.widget_shopper_dot, View.GONE);
        } else if (shopperActive) {
            views.setInt(R.id.widget_btn_chat, "setBackgroundResource", R.drawable.widget_btn_chat_super_bg);
            views.setImageViewResource(R.id.widget_chat_icon, R.drawable.ic_widget_chat);
            views.setTextColor(R.id.widget_chat_label, ContextCompat.getColor(context, R.color.forest_emerald_dark));
            views.setViewVisibility(R.id.widget_chat_badge, View.GONE);
            views.setViewVisibility(R.id.widget_shopper_dot, View.VISIBLE);
        } else {
            views.setInt(R.id.widget_btn_chat, "setBackgroundResource", R.drawable.widget_btn_chat_bg);
            views.setImageViewResource(R.id.widget_chat_icon, R.drawable.ic_widget_chat);
            views.setTextColor(R.id.widget_chat_label, ContextCompat.getColor(context, R.color.ink_main));
            views.setViewVisibility(R.id.widget_chat_badge, View.GONE);
            views.setViewVisibility(R.id.widget_shopper_dot, View.GONE);
        }

        manager.updateAppWidget(appWidgetId, views);
    }

    private static PendingIntent buildOpenAppPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction("com.yonimeir.familyshopping.OPEN_MAIN_APP");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent buildVoiceOverlayPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, VoiceOverlayActivity.class);
        intent.setAction("com.yonimeir.familyshopping.QUICK_ACTION_VOICE_OVERLAY");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent buildActionPendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction("com.yonimeir.familyshopping.QUICK_ACTION_" + action.toUpperCase());
        intent.putExtra(EXTRA_QUICK_ACTION, action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
