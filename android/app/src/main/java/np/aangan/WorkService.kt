package np.aangan

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import androidx.compose.runtime.snapshotFlow
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.launch
import np.aangan.core.Jobs
import np.aangan.core.State
import np.aangan.core.Tools
import np.aangan.core.Work
import np.aangan.core.t

/** Keeps long work alive when the reader is in another app, with a notification to follow, pause or cancel it. */
class WorkService : Service() {
    private val scope = MainScope()
    private var awake: PowerManager.WakeLock? = null
    override fun onBind(intent: Intent?) = null
    override fun onCreate() {
        super.onCreate()
        awake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aangan:work").apply { setReferenceCounted(false) }
        show()
        scope.launch { snapshotFlow { Jobs.list.map { listOf(it, it.state, (it.part * 200).toInt()) } }.conflate().collect { all ->
            if (all.isEmpty()) return@collect finish()
            show()
            if (Jobs.list.any { it.state != Work.Is.paused }) awake?.acquire(30 * 60_000L) else awake?.release()
            delay(400)
        } }
    }
    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        val all = Jobs.list.toList()
        when (intent?.action) { "pause" -> all.forEach { it.pause() }; "continue" -> all.forEach { it.resume() }; "cancel" -> all.forEach { it.cancel() } }
        show()
        if (Jobs.list.isEmpty()) finish()
        return START_NOT_STICKY
    }
    /** Android 15 gives this kind of work six hours a day. */
    override fun onTimeout(id: Int, type: Int) { Jobs.list.toList().forEach { it.pause() }; finish() }
    private fun finish() { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() { scope.cancel(); awake?.release(); on = false; if (!(application as App).shown) Tools.rest(); super.onDestroy() }

    private fun show() {
        val j = Jobs.list.firstOrNull { it.state == Work.Is.running } ?: Jobs.list.firstOrNull()
        val b = builder(this)
        if (j != null) {
            val paused = j.state == Work.Is.paused
            b.setContentTitle(t("job.${j.kind}")).setContentText(j.name()).setProgress(1000, (j.part * 1000).toInt(), false)
            b.action(t(if (paused) "job.continue" else "job.pause"), button(if (paused) "continue" else "pause")).action(t("job.cancel"), button("cancel"))
            if (paused) b.setSubText(t("job.paused"))
        }
        val n = b.setOngoing(true).setOnlyAlertOnce(true).build()
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(1, n) } catch (e: IllegalStateException) { stopSelf() }
    }
    private fun Notification.Builder.action(title: String, intent: PendingIntent): Notification.Builder =
        if (Build.VERSION.SDK_INT >= 23) addAction(Notification.Action.Builder(null, title, intent).build())
        else @Suppress("DEPRECATION") addAction(0, title, intent)
    private fun button(what: String) = PendingIntent.getService(this, what.hashCode(), Intent(this, WorkService::class.java).setAction(what), flags)

    companion object {
        private var on = false
        private val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0
        private fun builder(c: Context): Notification.Builder {
            val b = if (Build.VERSION.SDK_INT >= 26) {
                (c.getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(NotificationChannel("work", t("job.channel"), NotificationManager.IMPORTANCE_LOW))
                Notification.Builder(c, "work")
            } else @Suppress("DEPRECATION") Notification.Builder(c)
            return b.setSmallIcon(R.drawable.ic_note).setContentIntent(PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), flags))
        }
        /** Called whenever work starts, stops or pauses. */
        fun follow(c: Context) {
            if (Jobs.list.isEmpty()) { if (!on && !(c as App).shown) Tools.rest(); return }
            if (on) return
            val i = Intent(c, WorkService::class.java)
            // Refused when the app is not on the screen: then the work goes on for as long as the system lets it
            on = try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i); true } catch (_: IllegalStateException) { false }
        }
        fun tell(c: Context, text: String) {
            if (!State.notify || Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return
            (c.getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(2, builder(c).setContentTitle(t("app")).setContentText(text).setAutoCancel(true).build())
        }
    }
}
