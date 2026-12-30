package np.aangan.core

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.AudioDeviceInfoBuilder
import org.robolectric.shadows.ShadowAudioRecord

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.LEGACY)
class AudioTest {
    private lateinit var context: Context
    private lateinit var audio: AudioManager

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
        audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        ShadowAudioRecord.setSourceProvider {
            object : ShadowAudioRecord.AudioRecordSource {
                override fun readInByteArray(to: ByteArray, at: Int, size: Int, wait: Boolean): Int {
                    Thread.sleep(10)
                    return size
                }
            }
        }
    }

    @Test
    @Config(sdk = [21])
    @Suppress("DEPRECATION")
    fun callSoundApi21LegacyFocusAndSpeakerphone() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        audio.isSpeakerphoneOn = false
        audio.isWiredHeadsetOn = false
        audio.isBluetoothScoOn = false

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertTrue(audio.isSpeakerphoneOn)
            val focusReq = shadow.lastAudioFocusRequest
            assertNotNull(focusReq)
            assertEquals(AudioManager.STREAM_VOICE_CALL, focusReq.streamType)
            assertEquals(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, focusReq.durationHint)
        } finally {
            call.close()
        }
        assertNotNull(shadow.lastAbandonedAudioFocusListener)
        assertFalse(audio.isSpeakerphoneOn)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [21])
    @Suppress("DEPRECATION")
    fun callSoundApi21RespectsWiredHeadset() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        audio.isSpeakerphoneOn = false
        audio.isWiredHeadsetOn = true

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertFalse(audio.isSpeakerphoneOn)
        } finally {
            call.close()
        }
        assertFalse(audio.isSpeakerphoneOn)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [26])
    @Suppress("DEPRECATION")
    fun callSoundApi26AudioFocusRequestAndGetDevices() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        audio.isSpeakerphoneOn = false
        val speaker = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER).build()
        shadow.setOutputDevices(listOf(speaker))

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertTrue(audio.isSpeakerphoneOn)
            val focusReq = shadow.lastAudioFocusRequest?.audioFocusRequest
            assertNotNull(focusReq)
            assertEquals(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, focusReq!!.focusGain)
            assertEquals(AudioAttributes.USAGE_VOICE_COMMUNICATION, focusReq.audioAttributes.usage)
            assertEquals(AudioAttributes.CONTENT_TYPE_SPEECH, focusReq.audioAttributes.contentType)
        } finally {
            call.close()
        }
        assertNotNull(shadow.lastAbandonedAudioFocusRequest)
        assertFalse(audio.isSpeakerphoneOn)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [26])
    @Suppress("DEPRECATION")
    fun callSoundApi26ExternalDeviceSkipsSpeakerphone() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        audio.isSpeakerphoneOn = false
        val headset = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_WIRED_HEADSET).build()
        shadow.setOutputDevices(listOf(headset))

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertFalse(audio.isSpeakerphoneOn)
        } finally {
            call.close()
        }
        assertNotNull(shadow.lastAbandonedAudioFocusRequest)
        assertFalse(audio.isSpeakerphoneOn)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [31])
    fun callSoundApi31CommunicationDeviceAndAudioFocusRequest() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        val speaker = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER).build()
        shadow.setOutputDevices(listOf(speaker))
        shadow.setAvailableCommunicationDevices(listOf(speaker))

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertEquals(speaker, audio.communicationDevice)
            val focusReq = shadow.lastAudioFocusRequest?.audioFocusRequest
            assertNotNull(focusReq)
            assertEquals(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, focusReq!!.focusGain)
            assertEquals(AudioAttributes.USAGE_VOICE_COMMUNICATION, focusReq.audioAttributes.usage)
            assertEquals(AudioAttributes.CONTENT_TYPE_SPEECH, focusReq.audioAttributes.contentType)
        } finally {
            call.close()
        }
        assertNotNull(shadow.lastAbandonedAudioFocusRequest)
        assertNull(audio.communicationDevice)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [31])
    fun callSoundApi31ExternalDeviceSkipsSpeakerCommunicationDevice() {
        val shadow = shadowOf(audio)
        audio.mode = AudioManager.MODE_NORMAL
        val speaker = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER).build()
        val bt = AudioDeviceInfoBuilder.newBuilder().setType(AudioDeviceInfo.TYPE_BLUETOOTH_SCO).build()
        shadow.setOutputDevices(listOf(speaker, bt))
        shadow.setAvailableCommunicationDevices(listOf(speaker, bt))

        val call = CallSound(context, {}, {})
        try {
            assertTrue(call.open())
            assertEquals(AudioManager.MODE_IN_COMMUNICATION, audio.mode)
            assertNull(audio.communicationDevice)
        } finally {
            call.close()
        }
        assertNotNull(shadow.lastAbandonedAudioFocusRequest)
        assertNull(audio.communicationDevice)
        assertEquals(AudioManager.MODE_NORMAL, audio.mode)
    }

    @Test
    @Config(sdk = [21])
    fun soundPlayApi21InitializesAudioTrack() = runBlocking {
        val words = mutableListOf<Int>()
        Sound.play(ShortArray(240), 24000, intArrayOf(0)) { words += it }
        assertTrue(words.isEmpty() || words.first() == 0)
    }

    @Test
    @Config(sdk = [31])
    fun soundPlayApi31InitializesAudioTrack() = runBlocking {
        val words = mutableListOf<Int>()
        Sound.play(ShortArray(240), 24000, intArrayOf(0)) { words += it }
        assertTrue(words.isEmpty() || words.first() == 0)
    }
}
