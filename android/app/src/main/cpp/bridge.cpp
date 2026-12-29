// The Android side of core/include/aangan.h. Text crosses as UTF-8 byte arrays, because JNI's own strings are not UTF-8.
#include <jni.h>
#include <string>
#include <vector>
#include "aangan.h"

#define JAVA(type, name) extern "C" JNIEXPORT type JNICALL Java_np_aangan_core_Native_##name
static an_handle *H(jlong h) { return reinterpret_cast<an_handle *>(h); }

static std::string text(JNIEnv *env, jbyteArray a) {
    std::string s(static_cast<size_t>(env->GetArrayLength(a)), '\0');
    env->GetByteArrayRegion(a, 0, static_cast<jsize>(s.size()), reinterpret_cast<jbyte *>(&s[0]));
    return s;
}
static jbyteArray bytes(JNIEnv *env, const char *s) {
    if (!s) return nullptr;
    const auto n = static_cast<jsize>(std::char_traits<char>::length(s));
    jbyteArray a = env->NewByteArray(n);
    if (a) env->SetByteArrayRegion(a, 0, n, reinterpret_cast<const jbyte *>(s));
    return a;
}

JAVA(jlong, open)(JNIEnv *env, jclass, jint kind, jbyteArray dir) {
    char err[256] = "";
    const std::string d = text(env, dir);
    an_handle *h = kind == 0 ? an_voice_open(d.c_str(), err, sizeof err) : kind == 1 ? an_ear_open(d.c_str(), err, sizeof err)
                 : kind == 2 ? an_eye_open(d.c_str(), err, sizeof err) : an_keys_open(d.c_str(), err, sizeof err);
    if (!h) env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), err);
    return reinterpret_cast<jlong>(h);
}
JAVA(void, close)(JNIEnv *, jclass, jlong h) { an_close(H(h)); }
JAVA(jbyteArray, error)(JNIEnv *env, jclass, jlong h) { return bytes(env, an_error(H(h))); }

JAVA(jshortArray, say)(JNIEnv *env, jclass, jlong h, jbyteArray t, jbyteArray lang, jfloat rate) {
    const std::string a = text(env, t), b = text(env, lang);
    const int n = an_voice_say(H(h), a.c_str(), b.c_str(), rate);
    if (n < 0) return nullptr;
    jshortArray out = env->NewShortArray(n);
    if (out && n) env->SetShortArrayRegion(out, 0, n, an_voice_pcm(H(h)));
    return out;
}
JAVA(jintArray, marks)(JNIEnv *env, jclass, jlong h) {
    const int32_t *m = nullptr;
    const int n = an_voice_marks(H(h), &m);
    jintArray out = env->NewIntArray(n < 0 ? 0 : n);
    if (out && n > 0) env->SetIntArrayRegion(out, 0, n, m);
    return out;
}
JAVA(jbyteArray, follow)(JNIEnv *env, jclass, jlong h, jfloatArray pcm, jbyteArray expected) {
    const std::string e = text(env, expected);
    std::vector<float> wave(static_cast<size_t>(env->GetArrayLength(pcm)));
    env->GetFloatArrayRegion(pcm, 0, static_cast<jsize>(wave.size()), wave.data());
    const uint8_t *heard = nullptr;
    const int n = an_ear_follow(H(h), wave.data(), static_cast<int>(wave.size()), e.c_str(), &heard);
    if (n < 0) return nullptr;
    jbyteArray out = env->NewByteArray(n);
    if (out && n) env->SetByteArrayRegion(out, 0, n, reinterpret_cast<const jbyte *>(heard));
    return out;
}
JAVA(jbyteArray, heardText)(JNIEnv *env, jclass, jlong h) { return bytes(env, an_ear_text(H(h))); }
JAVA(jbyteArray, readPage)(JNIEnv *env, jclass, jlong h, jintArray argb, jint w, jint height) {
    std::vector<jint> px(static_cast<size_t>(w) * height);
    if (env->GetArrayLength(argb) < static_cast<jsize>(px.size())) return nullptr;
    env->GetIntArrayRegion(argb, 0, static_cast<jsize>(px.size()), px.data());
    for (jint &p : px) p = static_cast<jint>((static_cast<uint32_t>(p) & 0xFF00FF00u) | ((static_cast<uint32_t>(p) >> 16) & 0xFFu) | ((static_cast<uint32_t>(p) & 0xFFu) << 16));
    return bytes(env, an_eye_read(H(h), reinterpret_cast<const uint8_t *>(px.data()), w, height));
}
JAVA(jbyteArray, convert)(JNIEnv *env, jclass, jlong h, jbyteArray t) { return bytes(env, an_keys_convert(H(h), text(env, t).c_str())); }
JAVA(jbyteArray, choices)(JNIEnv *env, jclass, jlong h, jbyteArray t) { return bytes(env, an_keys_choices(H(h), text(env, t).c_str())); }
