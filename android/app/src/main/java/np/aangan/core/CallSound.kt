package np.aangan.core

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** The sound of a call: the microphone as pieces of 16 kHz, and the teacher's voice, 24 kHz, as it arrives. */
@Suppress("DEPRECATION")
class CallSound(context: Context, private val onPiece: (String) -> Unit, private val onSounding: (Boolean) -> Unit) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val main = Handler(Looper.getMainLooper())
    private val come = LinkedBlockingQueue<ByteArray>()
    @Volatile private var going = false
    @Volatile private var muted = false
    @Volatile private var hush = false
    private val before = audio.mode to audio.isSpeakerphoneOn
    private val focus = AudioManager.OnAudioFocusChangeListener { }
    /** How loud the reader and the teacher are, and how bright the teacher's voice is, 0 to 1. */
    @Volatile var mic = 0f; private set
    @Volatile var voice = 0f; private set
    @Volatile var bright = .5f; private set

    /** Opens the microphone. False when it cannot be had. */
    @SuppressLint("MissingPermission")
    fun open(): Boolean {
        val rate = 16000
        val room = max(AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), 6400)
        val r = try { AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room * 2) } catch (_: RuntimeException) { return false }
        if (r.state != AudioRecord.STATE_INITIALIZED) { r.release(); return false }
        // As in a phone call, so that the device takes the teacher's own voice out of the microphone
        audio.mode = AudioManager.MODE_IN_COMMUNICATION
        if (!audio.isWiredHeadsetOn && !audio.isBluetoothScoOn) audio.isSpeakerphoneOn = true
        audio.requestAudioFocus(focus, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        going = true
        thread(name = "call in") { listen(r) }
        thread(name = "call out") { speak() }
        return true
    }
    private fun listen(r: AudioRecord) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val helps = listOfNotNull(runCatching { if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(r.audioSessionId)?.also { it.enabled = true } else null }.getOrNull(), runCatching { if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(r.audioSessionId)?.also { it.enabled = true } else null }.getOrNull())
        try {
            r.startRecording()
            val piece = ByteArray(3200)  // a tenth of a second
            var at = 0
            while (going) {
                val n = r.read(piece, at, piece.size - at)
                if (n < 0) break
                at += n
                if (at < piece.size) continue
                at = 0
                if (muted) { mic = 0f; continue }
                var top = 0
                for (i in piece.indices step 8) top = max(top, abs(piece[i + 1].toInt() shl 8 or (piece[i].toInt() and 255)))
                mic = min(1f, top / 32768f * 2.6f)
                onPiece(Base64.encodeToString(piece, Base64.NO_WRAP))
            }
        } catch (_: IllegalStateException) { } finally { helps.forEach { it.release() }; runCatching { r.stop() }; r.release() }
    }
    private fun speak() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val rate = 24000
        val room = max(AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), 4800)
        val track = AudioTrack(AudioManager.STREAM_VOICE_CALL, rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT, room, AudioTrack.MODE_STREAM)
        if (track.state != AudioTrack.STATE_INITIALIZED) return track.release()
        var sounding = false
        var written = 0L
        val step = 960  // 20 ms in bytes
        val levels = ArrayDeque<FloatArray>()  // where it stands in the sound, how loud, how bright
        fun tell(on: Boolean) { if (sounding != on) { sounding = on; main.post { onSounding(on) } } }
        fun follow() { val head = track.playbackHeadPosition.toLong() and 0xffffffff; while (levels.isNotEmpty() && levels.first()[0] <= head) { val l = levels.removeFirst(); voice = l[1]; bright = l[2] } }
        fun reset() { track.pause(); track.flush(); levels.clear(); written = 0; voice = 0f; track.play() }
        try {
            track.play()
            var quiet = 0
            while (going) {
                if (hush) { hush = false; come.clear(); reset(); tell(false) }
                val piece = come.poll(20, TimeUnit.MILLISECONDS)
                if (piece == null) { follow(); if (++quiet > 90) levels.clear(); if (levels.isEmpty()) { voice = 0f; if (sounding && quiet > 12) tell(false) }; continue }
                quiet = 0; tell(true)
                var at = 0
                while (at < piece.size - 1 && going && !hush) {
                    val n = min(step, piece.size - at and 1.inv())
                    var sum = 0f; var cross = 0; var last = 0
                    for (i in at until at + n step 2) { val v = piece[i + 1].toInt() shl 8 or (piece[i].toInt() and 255); sum += v.toFloat() * v; if (v >= 0 != last >= 0) cross++; last = v }
                    levels.addLast(floatArrayOf(written.toFloat(), min(1f, sqrt(sum / (n / 2)) / 6600), min(1f, cross / (n / 16f))))
                    val w = track.write(piece, at, n)
                    if (w <= 0) break
                    at += w; written += w / 2
                    follow()
                }
            }
        } catch (_: IllegalStateException) { } finally { runCatching { track.stop() }; track.release() }
    }
    fun play(b64: String) { come.add(Base64.decode(b64, Base64.DEFAULT)) }
    fun hush() { hush = true; come.clear() }
    fun mute(on: Boolean) { muted = on }
    fun close() {
        if (!going) return
        going = false; come.clear()
        audio.abandonAudioFocus(focus)
        audio.isSpeakerphoneOn = before.second; audio.mode = before.first
    }
}
