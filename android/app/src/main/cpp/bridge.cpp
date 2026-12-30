// The Android side of core/include/aangan.h. Text crosses as UTF-8 byte arrays, because JNI's own strings are not UTF-8.
#include <jni.h>
#include <string>
#include <vector>
#include "aangan.h"
#ifdef __ANDROID__
#include <android/bitmap.h>
#endif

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
                 : kind == 2 ? an_eye_open(d.c_str(), err, sizeof err) : kind == 3 ? an_keys_open(d.c_str(), err, sizeof err) : kind == 4 ? an_translate_open(d.c_str(), err, sizeof err)
                 : an_mind_open(d.c_str(), err, sizeof err);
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

// The pixels of a Bitmap in place, as red, green, blue and alpha bytes. Tests on a computer copy them instead.
struct Pixels {
    JNIEnv *env; jobject map; int w = 0, h = 0; uint8_t *data = nullptr; bool write;
#ifdef __ANDROID__
    Pixels(JNIEnv *e, jobject m, bool to_write) : env(e), map(m), write(to_write) {
        AndroidBitmapInfo i;
        void *p = nullptr;
        if (AndroidBitmap_getInfo(e, m, &i) || i.format != ANDROID_BITMAP_FORMAT_RGBA_8888 || i.stride != i.width * 4 || AndroidBitmap_lockPixels(e, m, &p)) return;
        w = static_cast<int>(i.width); h = static_cast<int>(i.height); data = static_cast<uint8_t *>(p);
    }
    ~Pixels() { if (data) AndroidBitmap_unlockPixels(env, map); }
#else
    std::vector<jint> px;
    static jint swap(jint p) { const auto v = static_cast<uint32_t>(p); return static_cast<jint>((v & 0xFF00FF00u) | ((v >> 16) & 0xFFu) | ((v & 0xFFu) << 16)); }
    void move(const char *name) {
        jintArray a = env->NewIntArray(w * h);
        if (write) { for (jint &p : px) p = swap(p); env->SetIntArrayRegion(a, 0, w * h, px.data()); }
        env->CallVoidMethod(map, env->GetMethodID(env->GetObjectClass(map), name, "([IIIIIII)V"), a, 0, w, 0, 0, w, h);
        if (!write) { env->GetIntArrayRegion(a, 0, w * h, px.data()); for (jint &p : px) p = swap(p); }
        env->DeleteLocalRef(a);
    }
    Pixels(JNIEnv *e, jobject m, bool to_write) : env(e), map(m), write(to_write) {
        jclass c = e->GetObjectClass(m);
        w = e->CallIntMethod(m, e->GetMethodID(c, "getWidth", "()I")); h = e->CallIntMethod(m, e->GetMethodID(c, "getHeight", "()I"));
        px.resize(static_cast<size_t>(w) * h);
        if (!write) move("getPixels");
        data = reinterpret_cast<uint8_t *>(px.data());
    }
    ~Pixels() { if (write) move("setPixels"); }
#endif
};
JAVA(jbyteArray, readPage)(JNIEnv *env, jclass, jlong h, jobject map) {
    Pixels p(env, map, false);
    return p.data ? bytes(env, an_eye_read(H(h), p.data, p.w, p.h)) : nullptr;
}
JAVA(jlong, progress)(JNIEnv *, jclass) { int total = 0; const int n = an_eye_progress(&total); return static_cast<jlong>(n) << 32 | total; }
JAVA(jfloatArray, paperCorners)(JNIEnv *env, jclass, jobject map) {
    Pixels p(env, map, false);
    float c[8];
    if (!p.data || !an_paper_corners(p.data, p.w, p.h, c)) return nullptr;
    jfloatArray out = env->NewFloatArray(8);
    if (out) env->SetFloatArrayRegion(out, 0, 8, c);
    return out;
}
JAVA(jintArray, paperSize)(JNIEnv *env, jclass, jint w, jint h, jfloatArray corners, jint most) {
    float c[8];
    if (corners) env->GetFloatArrayRegion(corners, 0, 8, c);
    jint s[2];
    an_paper_size(w, h, corners ? c : nullptr, most, &s[0], &s[1]);
    jintArray out = env->NewIntArray(2);
    if (out) env->SetIntArrayRegion(out, 0, 2, s);
    return out;
}
JAVA(void, paperFlatten)(JNIEnv *env, jclass, jobject from, jfloatArray corners, jobject to) {
    float c[8];
    if (corners) env->GetFloatArrayRegion(corners, 0, 8, c);
    Pixels a(env, from, false), b(env, to, true);
    if (a.data && b.data) an_paper_flatten(a.data, a.w, a.h, corners ? c : nullptr, b.data, b.w, b.h);
}
JAVA(jbyteArray, translate)(JNIEnv *env, jclass, jlong h, jbyteArray t) { return bytes(env, an_translate(H(h), text(env, t).c_str())); }
JAVA(jbyteArray, ask)(JNIEnv *env, jclass, jlong h, jbyteArray name, jbyteArray given) { return bytes(env, an_mind_ask(H(h), text(env, name).c_str(), text(env, given).c_str())); }
JAVA(jbyteArray, convert)(JNIEnv *env, jclass, jlong h, jbyteArray t) { return bytes(env, an_keys_convert(H(h), text(env, t).c_str())); }
JAVA(jbyteArray, choices)(JNIEnv *env, jclass, jlong h, jbyteArray t) { return bytes(env, an_keys_choices(H(h), text(env, t).c_str())); }
JAVA(void, endingInit)(JNIEnv *env, jclass, jfloatArray state) {
    if (!state || env->GetArrayLength(state) < 3) return;
    an_ending e;
    an_ending_init(&e);
    const jfloat out[3] = {e.spoke, e.quiet, e.floor};
    env->SetFloatArrayRegion(state, 0, 3, out);
}
JAVA(jboolean, endingOver)(JNIEnv *env, jclass, jfloatArray state, jfloat loud, jfloat seconds) {
    if (!state || env->GetArrayLength(state) < 3) return JNI_FALSE;
    jfloat s[3];
    env->GetFloatArrayRegion(state, 0, 3, s);
    an_ending e{s[0], s[1], s[2]};
    const int over = an_ending_over(&e, loud, seconds);
    const jfloat out[3] = {e.spoke, e.quiet, e.floor};
    env->SetFloatArrayRegion(state, 0, 3, out);
    return over ? JNI_TRUE : JNI_FALSE;
}
