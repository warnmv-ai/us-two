package app.ustwo.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import java.io.File

/**
 * Our Little Space — Native Android Home-Screen & Supported Lock-Screen Widget.
 *
 * Includes:
 * - Latest shared drawing preview (masked on keyguard unless opted in)
 * - Partner activity & relationship status (partner name masked on keyguard unless opted in)
 * - Interactive ❤️ Love You and 🥺 Miss You buttons routed through UsTwoQuickActionReceiver
 * - Deep link to `ustwo://little-space`
 *
 * Platform honesty notes:
 * - Lock-screen widget support depends on Android version, OEM, and tablet/phone form factor.
 * - Full freehand drawing remains inside the app; widgets provide previews and quick actions.
 * - Background refreshes remain subject to Android battery optimization and FCM delivery.
 */
class UsTwoLittleSpaceWidget : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        updateWidget(context, appWidgetManager, appWidgetId)
    }

    companion object {
        const val PREFS_NAME = "ustwo_widget_prefs"
        const val KEY_PARTNER_NAME = "partner_name"
        const val KEY_LAST_ACTIVITY = "last_activity"
        const val KEY_RELATIONSHIP_STATUS = "relationship_status"
        const val KEY_LAST_UPDATED = "last_updated"
        const val KEY_SHOW_PREVIEW_ON_LOCK = "show_preview_on_lockscreen"
        const val KEY_SHOW_NAME_ON_LOCK = "show_partner_name_on_lockscreen"
        const val KEY_FEEDBACK_BANNER = "quick_action_feedback"
        const val KEY_FEEDBACK_UNTIL = "quick_action_feedback_until"
        const val PREVIEW_FILENAME = "latest_little_space.png"

        fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val category = options.getInt(
                AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY,
                1 // WIDGET_CATEGORY_HOME_SCREEN
            )
            val isKeyguard = category == 2 // WIDGET_CATEGORY_KEYGUARD
            val allowPreviewOnLock = prefs.getBoolean(KEY_SHOW_PREVIEW_ON_LOCK, false)
            val allowNameOnLock = prefs.getBoolean(KEY_SHOW_NAME_ON_LOCK, false)

            val partnerName = prefs.getString(KEY_PARTNER_NAME, "Your partner") ?: "Your partner"
            val activityText = prefs.getString(KEY_LAST_ACTIVITY, "Tap to draw together")
                ?: "Tap to draw together"
            val statusText = prefs.getString(KEY_RELATIONSHIP_STATUS, "UsTwo") ?: "UsTwo"
            val updatedAt = prefs.getString(KEY_LAST_UPDATED, "Our Little Space")
                ?: "Our Little Space"

            val feedbackUntil = prefs.getLong(KEY_FEEDBACK_UNTIL, 0L)
            val feedbackBanner = if (System.currentTimeMillis() < feedbackUntil) {
                prefs.getString(KEY_FEEDBACK_BANNER, null)
            } else {
                null
            }

            val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }

            val deepLinkIntent = Intent(Intent.ACTION_VIEW, Uri.parse("ustwo://little-space")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openAppIntent = PendingIntent.getActivity(context, appWidgetId, deepLinkIntent, pendingFlags)

            val loveIntent = Intent(context, UsTwoQuickActionReceiver::class.java).apply {
                action = UsTwoQuickActionReceiver.ACTION_LOVE_YOU
            }
            val lovePending = PendingIntent.getBroadcast(context, appWidgetId + 1000, loveIntent, pendingFlags)

            val missIntent = Intent(context, UsTwoQuickActionReceiver::class.java).apply {
                action = UsTwoQuickActionReceiver.ACTION_MISS_YOU
            }
            val missPending = PendingIntent.getBroadcast(context, appWidgetId + 2000, missIntent, pendingFlags)

            val layoutId = context.resources.getIdentifier("ustwo_widget_layout", "layout", context.packageName)
            if (layoutId == 0) return

            val views = RemoteViews(context.packageName, layoutId)
            val titleId = context.resources.getIdentifier("widget_title", "id", context.packageName)
            val metaId = context.resources.getIdentifier("widget_meta", "id", context.packageName)
            val statusId = context.resources.getIdentifier("widget_status", "id", context.packageName)
            val previewId = context.resources.getIdentifier("widget_preview", "id", context.packageName)
            val loveBtnId = context.resources.getIdentifier("widget_btn_love", "id", context.packageName)
            val missBtnId = context.resources.getIdentifier("widget_btn_miss", "id", context.packageName)
            val rootId = context.resources.getIdentifier("widget_root", "id", context.packageName)

            if (isKeyguard && !allowNameOnLock) {
                views.setTextViewText(titleId, "Our Little Space")
                views.setTextViewText(metaId, feedbackBanner ?: "Private update waiting")
                if (statusId != 0) views.setTextViewText(statusId, "Locked")
            } else {
                views.setTextViewText(titleId, partnerName)
                views.setTextViewText(metaId, feedbackBanner ?: activityText)
                if (statusId != 0) views.setTextViewText(statusId, "$statusText · $updatedAt")
            }

            if (previewId != 0) {
                val previewFile = File(context.filesDir, PREVIEW_FILENAME)
                if ((!isKeyguard || allowPreviewOnLock) && previewFile.exists()) {
                    val bitmap = BitmapFactory.decodeFile(previewFile.absolutePath)
                    if (bitmap != null) {
                        views.setImageViewBitmap(previewId, bitmap)
                        views.setViewVisibility(previewId, View.VISIBLE)
                    } else {
                        views.setViewVisibility(previewId, View.GONE)
                    }
                } else {
                    views.setViewVisibility(previewId, View.GONE)
                }
            }

            if (rootId != 0) views.setOnClickPendingIntent(rootId, openAppIntent)
            if (loveBtnId != 0) views.setOnClickPendingIntent(loveBtnId, lovePending)
            if (missBtnId != 0) views.setOnClickPendingIntent(missBtnId, missPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
