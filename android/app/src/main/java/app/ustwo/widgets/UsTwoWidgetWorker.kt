package app.ustwo.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Battery-respecting WorkManager task to refresh Our Little Space widgets
 * on a conservative interval without aggressive polling.
 */
class UsTwoWidgetWorker(
    private val context: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(context, workerParams) {

    override suspend fun doWork(): Result {
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(ComponentName(context, UsTwoLittleSpaceWidget::class.java))
        for (id in ids) {
            UsTwoLittleSpaceWidget.updateWidget(context, manager, id)
        }
        return Result.success()
    }

    companion object {
        private const val WORK_NAME = "ustwo_widget_refresh"

        fun schedule(context: Context) {
            val req = PeriodicWorkRequestBuilder<UsTwoWidgetWorker>(30, TimeUnit.MINUTES)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }
    }
}
