package np.aangan.core

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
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
class CallSound(context: Context, private val onPiece: (String) -> Unit, private val onSounding: (Boolean) -> Unit) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val main = Handler(Looper.getMainLooper())
    private val come = LinkedBlockingQueue<ByteArray>()
    @Volatile private var going = false
    @Volatile private var muted = false
    @Volatile private var hush = false
    private val beforeMode = audio.mode
    private val beforeSpeakerphone = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) isLegacySpeakerphoneOn() else false
    private val focus = AudioManager.OnAudioFocusChangeListener { }
    private var focusRequest: Any? = null
    private val voiceAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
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
        routeSpeakerIfNeeded()
        requestVoiceFocus()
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
        val track = AudioTrack(
            voiceAttributes,
            AudioFormat.Builder()
                .setSampleRate(rate)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build(),
            room,
            AudioTrack.MODE_STREAM,
            AudioManager.AUDIO_SESSION_ID_GENERATE,
        )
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
        abandonVoiceFocus()
        restoreRouting()
        audio.mode = beforeMode
    }

    private fun hasExternalOutput(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return hasLegacyHeadset()
        return audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { d ->
            when (d.type) {
                AudioDeviceInfo.TYPE_WIRED_HEADSET,
                AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                AudioDeviceInfo.TYPE_USB_DEVICE,
                AudioDeviceInfo.TYPE_USB_ACCESSORY -> true
                else -> isModernExternalOutput(d.type)
            }
        }
    }

    private fun isModernExternalOutput(type: Int): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && type == AudioDeviceInfo.TYPE_USB_HEADSET) return true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && type == AudioDeviceInfo.TYPE_HEARING_AID) return true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER)) return true
        return false
    }

    private fun routeSpeakerIfNeeded() {
        if (hasExternalOutput()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.availableCommunicationDevices
                .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                ?.let { audio.setCommunicationDevice(it) }
        } else {
            setLegacySpeakerphoneOn(true)
        }
    }

    private fun restoreRouting() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audio.clearCommunicationDevice()
        } else {
            setLegacySpeakerphoneOn(beforeSpeakerphone)
        }
    }

    private fun requestVoiceFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(voiceAttributes)
                .setOnAudioFocusChangeListener(focus)
                .build()
            focusRequest = req
            audio.requestAudioFocus(req)
        } else {
            requestLegacyFocus()
        }
    }

    private fun abandonVoiceFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            (focusRequest as? AudioFocusRequest)?.let { audio.abandonAudioFocusRequest(it) }
            focusRequest = null
        } else {
            abandonLegacyFocus()
        }
    }

    @Suppress("DEPRECATION")
    private fun isLegacySpeakerphoneOn(): Boolean = audio.isSpeakerphoneOn

    @Suppress("DEPRECATION")
    private fun setLegacySpeakerphoneOn(on: Boolean) { audio.isSpeakerphoneOn = on }

    @Suppress("DEPRECATION")
    private fun hasLegacyHeadset(): Boolean = audio.isWiredHeadsetOn || audio.isBluetoothScoOn

    @Suppress("DEPRECATION")
    private fun requestLegacyFocus() { audio.requestAudioFocus(focus, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) }

    @Suppress("DEPRECATION")
    private fun abandonLegacyFocus() { audio.abandonAudioFocus(focus) }
}
