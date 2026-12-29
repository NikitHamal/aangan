/* Aangan core: speech, listening, reading print and Roman typing for Nepali, on the device.
 *
 * One plain C interface used by the Android app (JNI) and the Windows app (Rust FFI). The web app runs the same
 * engines as WebAssembly and shares the scripts in core/js, so all three say, hear and read the same things.
 *
 * Every handle belongs to one thread at a time. Strings are UTF-8. Nothing here touches the network. */
#ifndef AANGAN_H
#define AANGAN_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct an_handle an_handle;

/* Each opens a folder of downloaded model files (see spec/models.json). On failure returns NULL and fills err. */
an_handle *an_voice_open(const char *dir, char *err, int err_len);
an_handle *an_ear_open(const char *dir, char *err, int err_len);
an_handle *an_eye_open(const char *dir, char *err, int err_len);
an_handle *an_keys_open(const char *dir, char *err, int err_len);
void an_close(an_handle *h);

/* What went wrong in the last call that failed, or "". */
const char *an_error(const an_handle *h);

/* Speaks one sentence. lang is "ne" or "en"; rate 1 is normal. Returns the number of 24 kHz mono samples, or -1.
 * an_voice_marks gives one start time per word of the text, in samples; words are split at white space. */
int an_voice_say(an_handle *h, const char *text, const char *lang, float rate);
const int16_t *an_voice_pcm(const an_handle *h);
int an_voice_marks(const an_handle *h, const int32_t **marks);

/* Listens to 16 kHz mono speech for the words of a known sentence. Returns the number of words, or -1.
 * heard[i] is how surely word i was said, 0 to 100. an_ear_text is what was understood without knowing the sentence. */
int an_ear_follow(an_handle *h, const float *pcm, int samples, const char *expected, const uint8_t **heard);
const char *an_ear_text(const an_handle *h);

/* Reads the printed text of a page. rgba is w*h*4 bytes. Returns a JSON array of lines in reading order,
 * [{"t":"text","c":0.98,"b":[x,y,w,h]}], valid until the next call, or NULL. */
const char *an_eye_read(an_handle *h, const uint8_t *rgba, int w, int h_px);

/* Roman letters to Devanagari: a whole line, or the best spellings of one word as a JSON array. */
const char *an_keys_convert(an_handle *h, const char *text);
const char *an_keys_choices(an_handle *h, const char *word);

#ifdef __cplusplus
}
#endif
#endif
