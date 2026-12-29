package np.aangan.core

import android.annotation.SuppressLint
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
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/** Playing and recording. Playing stops when its coroutine is cancelled; the microphone is only open inside [record]. */
object Sound {
    /** Plays 16-bit mono samples. Calls onWord on the main thread with the index of the word being said. */
    @Suppress("DEPRECATION")
    suspend fun play(pcm: ShortArray, rate: Int, marks: IntArray = IntArray(0), onWord: (Int) -> Unit = {}) {
        if (pcm.isEmpty()) return
        // Streamed, because old devices refuse a whole page of speech in one buffer
        val room = max(AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), 8192) * 2
        val track = AudioTrack(AudioManager.STREAM_MUSIC, rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT, room, AudioTrack.MODE_STREAM)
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

    suspend fun playWav(wav: ByteArray) {
        if (wav.size < 46 || String(wav, 0, 4) != "RIFF") return
        val b = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
        var at = 12
        var rate = 16000
        while (at + 8 <= wav.size) {
            val size = b.getInt(at + 4)
            when (String(wav, at, 4)) {
                "fmt " -> { if (b.getShort(at + 8).toInt() != 1 || b.getShort(at + 10).toInt() != 1 || b.getShort(at + 22).toInt() != 16) return; rate = b.getInt(at + 12) }
                "data" -> { val n = min(size, wav.size - at - 8) / 2; return play(ShortArray(n) { b.getShort(at + 8 + it * 2) }, rate.coerceIn(8000, 48000)) }
            }
            at += 8 + size + (size and 1)
            if (size < 0) return
        }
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
            var spoke = 0f; var quiet = 0f; var floor = .01f
            while (isActive && going() && size < most * rate) {
                val n = mic.read(part, 0, part.size)
                if (n <= 0) break
                if (size + n > out.size) out = out.copyOf(out.size * 2)
                var sum = 0f
                for (i in 0 until n) { val v = part[i] / 32768f; out[size + i] = v; sum += v * v }
                size += n
                val loud = sqrt(sum / n)
                val step = n / rate.toFloat()
                floor = min(floor * 1.005f, max(.002f, loud))
                if (loud > max(.012f, floor * 3)) { spoke += step; quiet = 0f } else quiet += step
                onLevel(min(1f, loud * 6))
                if (pause && spoke > .5f && quiet > 1.4f) break
            }
            out.copyOf(size)
        } finally { runCatching { mic.stop() }; mic.release() }
    }

    fun toWav(samples: FloatArray, rate: Int = 16000): ByteArray {
        var peak = .05f
        for (s in samples) peak = max(peak, abs(s))
        val b = ByteBuffer.allocate(44 + samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()).putInt(36 + samples.size * 2).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16).put("data".toByteArray()).putInt(samples.size * 2)
        for (s in samples) b.putShort((s / peak * 29000).roundToInt().toShort())  // even loudness across speakers
        return b.array()
    }
}
