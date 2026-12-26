package app.ustwo.widgets

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.work.Data
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.functions.FirebaseFunctions

/**
 * Handles interactive Love You & Miss You taps from the Android widget.
 * Enforces a 20s local debounce, plays subtle haptic feedback respecting system settings,
 * shows sender confirmation on the widget, and dispatches the authenticated Firebase callable.
 */
class UsTwoQuickActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val kind = when (intent.action) {
            ACTION_LOVE_YOU -> "love_you"
            ACTION_MISS_YOU -> "miss_you"
            else -> return
        }

        val prefs = context.getSharedPreferences(UsTwoLittleSpaceWidget.PREFS_NAME, Context.MODE_PRIVATE)
        val cooldownKey = "cooldown_$kind"
        val now = System.currentTimeMillis()
        if (now < prefs.getLong(cooldownKey, 0L)) {
            showBanner(context, prefs, "Sent a moment ago — hold tight")
            return
        }

        prefs.edit().putLong(cooldownKey, now + 20_000L).apply()
        triggerShortHaptic(context, prefs.getBoolean("haptics_enabled", true))

        val label = if (kind == "love_you") "Love You sent ❤️" else "Miss You sent 🥺"
        showBanner(context, prefs, label)

        val request = OneTimeWorkRequestBuilder<UsTwoQuickActionWorker>()
            .setInputData(Data.Builder().putString("kind", kind).build())
            .build()
        WorkManager.getInstance(context).enqueue(request)
    }

    private fun showBanner(context: Context, prefs: android.content.SharedPreferences, message: String) {
        prefs.edit()
            .putString(UsTwoLittleSpaceWidget.KEY_FEEDBACK_BANNER, message)
            .putLong(UsTwoLittleSpaceWidget.KEY_FEEDBACK_UNTIL, System.currentTimeMillis() + 5_000L)
            .apply()
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(ComponentName(context, UsTwoLittleSpaceWidget::class.java))
        for (id in ids) {
            UsTwoLittleSpaceWidget.updateWidget(context, manager, id)
        }
    }

    private fun triggerShortHaptic(context: Context, enabled: Boolean) {
        if (!enabled) return
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createOneShot(22L, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(22L)
            }
        } catch (_: SecurityException) {
            // Respect OS restrictions gracefully
        }
    }

    companion object {
        const val ACTION_LOVE_YOU = "app.ustwo.widgets.ACTION_LOVE_YOU"
        const val ACTION_MISS_YOU = "app.ustwo.widgets.ACTION_MISS_YOU"
    }
}

class UsTwoQuickActionWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val kind = inputData.getString("kind") ?: return Result.failure()
        val user = FirebaseAuth.getInstance().currentUser ?: return Result.failure()
        val prefs = applicationContext.getSharedPreferences(UsTwoLittleSpaceWidget.PREFS_NAME, Context.MODE_PRIVATE)
        val relationshipId = prefs.getString("relationship_id", null) ?: return Result.failure()

        if (user.uid.isBlank() || relationshipId.isBlank()) return Result.failure()

        val payload = hashMapOf(
            "relationshipId" to relationshipId,
            "kind" to kind
        )

        return try {
            val task = FirebaseFunctions.getInstance()
                .getHttpsCallable("sendQuickAction")
                .call(payload)
            com.google.android.gms.tasks.Tasks.await(task)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
