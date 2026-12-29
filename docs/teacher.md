# Habre, the teacher

Habre (हाब्रे, a red panda) can be called or written to. He speaks Nepali and English, sees the page that is open, and can use the app: open a page, point at words, read aloud, translate, look words up, save them, write a note, start long work, change a setting, and draw on a board. He asks before anything is deleted.

He is optional. Everything else in Aangan works without him, and without internet.

## How it works

Habre is Google's Gemini, reached straight from the device with the reader's own key from Google AI Studio. There is no server of ours in between and no shared key.

- **Calls** use `gemini-4-live` over a WebSocket: sound both ways, and a picture a second when the camera is on.
- **Writing** uses `gemini-helium` or `gemini-4-hydrogen`.
- `core/js/teacher.js` holds the messages, the instructions, the list of things he can do, and what to do when a connection drops. `core/js/board.js` turns his notes into drawings. `core/js/avatar.js` moves his face with the sound. All three apps run these files.
- Each app carries out what he asks for: `web/js/hands.js`, `core/Hand.kt` in Android, `src/hand.rs` in Windows.

A call goes on while the reader moves around inside the app. When the app goes out of sight, the microphone and camera stop at once, and the call ends after twenty seconds. Closing the app ends it.

The app counts requests, minutes and tokens for each model and starts again at midnight Pacific time, as Google does. The count is kept on the device. Google's own page has the exact limits.

## The key

The setup has three steps: open Google AI Studio, create a key, paste it. The key is checked once and then kept only on the device, in the app's own storage. It is sent to Google and nowhere else. "Remove the key" deletes it.

## Who may use it

Read this before offering Aangan to a school.

- Google's terms require the owner of the key to be **18 or older**, and do not allow its API in apps directed towards people under 18, or likely to be used by them.
- With a free key, Google may use what is sent to improve its products, and people may read it. In the European Economic Area, Switzerland and the United Kingdom only paid keys may be offered to users.

So Habre is off until an adult says that they are 18 and adds their own key, and the setup says where voice, pictures and text go. For a school, or any release meant for children, **switch him off**: set `"teacher": false` in `spec/site.json`, run `python3 tools/sync.py`, and build. The teacher then disappears from all three apps and from the site. A service whose terms allow students could take his place in `core/js/teacher.js`.

## Testing

`tests/gemini.cjs` stands in for Google's service. The web, Android and Windows tests use it, so they need no key and no network. Real calls have to be tried by hand with a key before a release.
