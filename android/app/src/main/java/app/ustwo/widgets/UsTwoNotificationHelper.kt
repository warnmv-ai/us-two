package app.ustwo.widgets

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build

/**
 * Registers dedicated UsTwo notification channels so users can independently customize
 * sound, vibration, and Do Not Disturb behavior for Love You and Miss You reminders.
 */
object UsTwoNotificationHelper {
    const val CHANNEL_LOVE_YOU = "ustwo_love_you"
    const val CHANNEL_MISS_YOU = "ustwo_miss_you"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val loveChannel = NotificationChannel(
            CHANNEL_LOVE_YOU,
            "Love You Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Gentle alerts when your partner taps Love You."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 60, 80, 90)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        val missChannel = NotificationChannel(
            CHANNEL_MISS_YOU,
            "Miss You Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Gentle alerts when your partner taps Miss You."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 80, 110, 60)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }

        manager.createNotificationChannel(loveChannel)
        manager.createNotificationChannel(missChannel)
    }
}
