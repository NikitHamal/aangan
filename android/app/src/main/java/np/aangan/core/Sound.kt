package np.aangan.core

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Hears when somebody has finished: true after a pause that follows speech, or when nobody says anything. */
class Ending {
    private var spoke = 0f; private var quiet = 0f; private var floor = .01f
    fun over(loud: Float, seconds: Float): Boolean {
        floor = min(floor * (1 + seconds * .08f), max(.002f, loud))
        if (loud > max(.012f, floor * 3)) { spoke += seconds; quiet = 0f } else quiet += seconds
        return spoke > .5f && quiet > 1.4f || spoke < .2f && quiet > 12f
    }
}

/** Playing and recording. Playing stops when its coroutine is cancelled; the microphone is only open inside [record]. */
object Sound {
    /** Plays 16-bit mono samples. Calls onWord on the main thread with the index of the word being said. */
    suspend fun play(pcm: ShortArray, rate: Int, marks: IntArray = IntArray(0), onWord: (Int) -> Unit = {}) {
        if (pcm.isEmpty()) return
        // Streamed, because old devices refuse a whole page of speech in one buffer
        val room = max(AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), 8192) * 2
        val track = AudioTrack(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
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
        try { coroutineScope {
            track.play()
            val writer = launch(Dispatchers.IO) {
                var from = 0
                while (from < pcm.size && isActive) { val n = track.write(pcm, from, min(2048, pcm.size - from)); if (n <= 0) break; from += n }
                if (isActive) track.stop()  // plays what is still in the buffer
            }
            var last = -1
            var still = 0
            var before = -1
            while (true) {
                val at = track.playbackHeadPosition
                if (at >= pcm.size || writer.isCompleted && before > at) break
                still = if (at == before) still + 1 else 0
                if (still > 60) break  // some old devices stop a little before the end, or never start
                before = at
                var w = last
                while (w + 1 < marks.size && marks[w + 1] <= at) w++
                if (w != last) { last = w; onWord(w) }
                delay(16)
            }
            writer.cancel()
        } } finally { withContext(NonCancellable + Dispatchers.IO) { runCatching { track.pause() }; track.release() } }
    }

    /** Records 16 kHz mono until the coroutine is told to stop, 60 seconds pass, or, with [pause], a silence follows speech. */
    @SuppressLint("MissingPermission")
    suspend fun record(pause: Boolean, most: Int = 60, going: () -> Boolean, onLevel: (Float) -> Unit): FloatArray? = withContext(Dispatchers.IO) {
        val rate = 16000
        val room = max(AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), 8192)
        val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, room * 2)
        try {
            if (mic.state != AudioRecord.STATE_INITIALIZED) return@withContext null
            mic.startRecording()
            var out = FloatArray(rate * 10)
            var size = 0
            val part = ShortArray(1024)
            val ending = Ending()
            while (isActive && going() && size < most * rate) {
                val n = mic.read(part, 0, part.size)
                if (n <= 0) break
                if (size + n > out.size) out = out.copyOf(out.size * 2)
                var sum = 0f
                for (i in 0 until n) { val v = part[i] / 32768f; out[size + i] = v; sum += v * v }
                size += n
                val loud = sqrt(sum / n)
                onLevel(min(1f, loud * 6))
                if (ending.over(loud, n / rate.toFloat()) && pause) break
            }
            out.copyOf(size)
        } finally { runCatching { mic.stop() }; mic.release() }
    }
}
