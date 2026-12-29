package np.aangan.core

import android.util.Base64
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlin.concurrent.thread

/**
 * The little of WebSocket (RFC 6455) that a call needs: text out, text in, pings answered. Nothing else in the app talks this way,
 * so it is not worth a library. onEnd hears once why the connection ended: an HTTP answer, a close code, or neither.
 */
class WebSocket(address: String, private val onOpen: () -> Unit, private val onText: (String) -> Unit, private val onEnd: (http: Int, close: Int, why: String) -> Unit) {
    private val to = URI(address)
    private val random = SecureRandom()
    private val writer = Executors.newSingleThreadExecutor { Thread(it, "socket out") }
    @Volatile private var socket: Socket? = null
    @Volatile private var out: OutputStream? = null
    @Volatile private var over = false

    init { thread(name = "socket in", isDaemon = true) { run() } }

    private fun run() {
        var http = 0; var close = 0; var why = ""
        try {
            val s = connect()
            val input = BufferedInputStream(s.getInputStream(), 32768)
            val nonce = Base64.encodeToString(ByteArray(16).also(random::nextBytes), Base64.NO_WRAP)
            s.getOutputStream().write("GET ${to.rawPath}?${to.rawQuery ?: ""} HTTP/1.1\r\nHost: ${to.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: $nonce\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Aangan\r\n\r\n".toByteArray())
            http = line(input).split(' ').getOrNull(1)?.toIntOrNull() ?: 0
            var length = 0; var accept = ""
            while (true) { val l = line(input); if (l.isEmpty()) break; val v = l.substringAfter(':').trim(); when (l.substringBefore(':').lowercase()) { "content-length" -> length = v.toIntOrNull() ?: 0; "sec-websocket-accept" -> accept = v } }
            if (http != 101) { why = String(ByteArray(minOf(length, 4000)).also { read(input, it) }); throw IOException("http $http") }
            http = 0
            if (accept != Base64.encodeToString(MessageDigest.getInstance("SHA-1").digest((nonce + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray()), Base64.NO_WRAP)) throw IOException("handshake")
            s.soTimeout = 45000
            out = s.getOutputStream()
            onOpen()
            val text = ByteArrayOutputStream()
            var asked = false
            while (!over) {
                val first = try { input.read() } catch (e: java.net.SocketTimeoutException) { if (asked) throw e; asked = true; frame(9, ByteArray(0)); continue }
                if (first < 0) throw IOException("end")
                asked = false
                var n = (input.read() and 127).toLong()
                if (n == 126L) n = number(input, 2) else if (n == 127L) n = number(input, 8)
                if (n > 32_000_000) throw IOException("size")
                val body = ByteArray(n.toInt()).also { read(input, it) }
                when (first and 15) {
                    8 -> { if (body.size >= 2) { close = (body[0].toInt() and 255 shl 8) or (body[1].toInt() and 255); why = String(body, 2, body.size - 2) }; frame(8, body.copyOf(minOf(2, body.size))); break }
                    9 -> frame(10, body)
                    10 -> Unit
                    else -> { text.write(body); if (first and 128 != 0) { onText(text.toString("UTF-8")); text.reset() } }
                }
            }
        } catch (e: Exception) { if (why.isEmpty()) why = "" } finally {
            shut()
            if (!over) { over = true; onEnd(http, close, why) }
        }
    }
    private fun connect(): Socket {
        val safe = to.scheme == "wss"
        val port = if (to.port > 0) to.port else if (safe) 443 else 80
        val plain = Socket().apply { tcpNoDelay = true; connect(InetSocketAddress(to.host, port), 10000); soTimeout = 15000 }
        socket = plain
        if (!safe) return plain
        val s = (HttpsURLConnection.getDefaultSSLSocketFactory() as SSLSocketFactory).createSocket(plain, to.host, port, true) as SSLSocket
        socket = s
        s.startHandshake()
        // A bare socket does not compare the name in the certificate by itself
        if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(to.host, s.session)) throw IOException("certificate")
        return s
    }
    private fun line(i: BufferedInputStream): String { val b = StringBuilder(); while (true) { val c = i.read(); if (c < 0) throw IOException("end"); if (c == 10) return b.toString().trimEnd('\r'); b.append(c.toChar()); if (b.length > 8000) throw IOException("line") } }
    private fun number(i: BufferedInputStream, n: Int): Long { var v = 0L; repeat(n) { v = v shl 8 or i.read().toLong() }; return if (v < 0) throw IOException("size") else v }
    private fun read(i: BufferedInputStream, to: ByteArray) { var at = 0; while (at < to.size) { val n = i.read(to, at, to.size - at); if (n < 0) throw IOException("end"); at += n } }

    private fun frame(kind: Int, body: ByteArray) {
        runCatching { writer.execute {
            val o = out ?: return@execute
            val mask = ByteArray(4).also(random::nextBytes)
            val head = ByteArrayOutputStream(14)
            head.write(128 or kind)
            when { body.size < 126 -> head.write(128 or body.size); body.size < 65536 -> { head.write(254); head.write(body.size shr 8); head.write(body.size) }; else -> { head.write(255); for (k in 7 downTo 0) head.write((body.size.toLong() shr (8 * k)).toInt()) } }
            head.write(mask)
            for (i in body.indices) body[i] = (body[i].toInt() xor mask[i and 3].toInt()).toByte()
            try { o.write(head.toByteArray()); o.write(body); o.flush() } catch (_: IOException) { shut() }
        } }
    }
    fun send(text: String) = frame(1, text.toByteArray())
    /** Ends it from this side. onEnd is not called. */
    fun close() {
        over = true
        frame(8, byteArrayOf(3, 0xE8.toByte()))
        runCatching { writer.execute { shut() } }
        writer.shutdown()
        if (out == null) shut()
    }
    private fun shut() { val s = socket; if (s != null) thread(isDaemon = true) { runCatching { s.close() } }; if (over) writer.shutdown() }
}
