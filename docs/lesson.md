# The learning rules

`web/js/lesson.js`, `android/.../core/Lesson.kt` and `windows/src/lesson.rs` hold the same rules. `spec/lesson-fixtures.json` holds answers for real books. `node tools/fixtures.mjs` writes it from the JavaScript version; the tests of the other two compare against it. Change all three together.

## The bridge

| step | page shows |
|---|---|
| 1 | home language |
| 2 | home language, school language under it |
| 3 | school language, home language under it |
| 4 | school language |

After practice: five of six right moves one step up, two or fewer moves one step down, anything between stays. The child or teacher can change the step at any time.

This follows the class 1 to 3 curriculum, which asks for a gradual move from the first language to the second. The thresholds are our starting guess, to be set with teachers.

## Practice

Up to six questions from the pages just read, in two rounds of three kinds:

1. **Picture:** a home-language line, three pictures.
2. **Meaning:** a home-language sentence, three school-language sentences.
3. **Order:** put the words of a school-language sentence in order.

A page takes part only if it has text in both languages. Meaning and order need the same number of sentences on both sides, so that sentence 2 is really the translation of sentence 2. Books too short for a kind of question skip it. A wrong answer shows the right one and moves on. There are no points, timers or streaks.

Choices come from a small random generator (mulberry32) seeded with the book and the round. The same round is the same on every device, so a class can answer together.
