/* The shared scripts, placed in the binary as they are. Paths are relative to core/, which must be on the include path. */
#if defined(__i386__) && defined(_WIN32)
#define NAME(x) _##x
#else
#define NAME(x) x
#endif
#if defined(_WIN32)
    .section .rdata,"dr"
#elif defined(__APPLE__)
    .const
#else
    .section .rodata
#endif
#define SCRIPT(symbol, path) \
    .globl NAME(an_js_##symbol) ; .balign 8 ; NAME(an_js_##symbol): ; .incbin path ; .byte 0 ; \
    .globl NAME(an_js_##symbol##_end) ; NAME(an_js_##symbol##_end): ; .byte 0

SCRIPT(host, "js/host.js")
SCRIPT(voice, "js/voice.js")
SCRIPT(ear, "js/ear.js")
SCRIPT(keys, "js/keys.js")
SCRIPT(mind, "js/mind.js")
SCRIPT(page, "js/page.js")
SCRIPT(phrase, "js/phrase.js")
SCRIPT(article, "js/article.js")
SCRIPT(online, "js/online.js")
SCRIPT(meaning, "js/meaning.js")
SCRIPT(teacher, "js/teacher.js")
SCRIPT(board, "js/board.js")
SCRIPT(avatar, "js/avatar.js")
SCRIPT(draw, "js/draw.js")
SCRIPT(chalk, "js/chalk.js")
SCRIPT(hand, "js/hand.js")
SCRIPT(pictures, "js/pictures.js")
SCRIPT(how, "js/how.js")
SCRIPT(rough, "third_party/board/rough.js")
SCRIPT(dagre, "third_party/board/dagre.js")
SCRIPT(freehand, "third_party/board/freehand.js")
SCRIPT(g2p, "third_party/sakhiya/g2p.js")
SCRIPT(voca, "third_party/sakhiya/voca_frontend.js")
SCRIPT(prosody, "third_party/sakhiya/prosody.js")
SCRIPT(mixed, "third_party/sakhiya/mixed.js")
SCRIPT(tts, "third_party/sakhiya/tts.js")
SCRIPT(tlm, "third_party/transliteration/tlm.js")
SCRIPT(voice_config, "data/voice.json")
SCRIPT(linguistic_rules, "data/linguistic-rules.v1.json")
SCRIPT(tokenizer, "data/tokenizer.json")
SCRIPT(cmvn, "data/cmvn.json")
SCRIPT(charset, "data/charset.json")
#if defined(__linux__) && defined(__ELF__)
    .section .note.GNU-stack,"",%progbits
#endif
