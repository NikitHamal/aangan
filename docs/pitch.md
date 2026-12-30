# Presenting Aangan

Three minutes, with the product open the whole time. Bring a real textbook.

1. **The problem (25 s).** Hold up the book. "Every student in Sudurpashchim has this. The curriculum is already in it. But at seven in the evening, if you do not understand this page, there is nobody to ask."
2. **The page speaks (50 s).** Airplane mode on. Scan the page in front of the judges. Play it, let the words light up, tap one for its meaning. "No internet. The page reader, the voice, the speech recognition and the Roman typing are small models made in Nepal. The first three together are 46 megabytes." Then turn the internet on and translate the page. "Translating a new page is the one thing here that needs the internet."
3. **Read back (20 s).** Read one sentence aloud and show the words it heard. "It does not mark children. It only offers the missed words again."
4. **A whole book (20 s).** Open a textbook PDF, choose Translate everything, leave the page, show the work going on.
5. **Habre (45 s).** Internet on. Call him, ask in Nepali about the page. He opens it, points and draws. "He is optional and needs an adult's own key. Everything you saw before works without him."
6. **Any device (20 s).** Show the same page on a second device, in the Windows or web app.

## By the judging criteria

| criterion | what to point to |
|---|---|
| Problem understanding, 15 | the content exists but cannot be used alone: [impact.md](impact.md) |
| Innovation, 25 | any page becomes a lesson that speaks, offline; small Nepali models on the device; a teacher who can use the app he lives in |
| Feasibility, 20 | works on Android 5 and Windows 7, one download per device, free hosting: [architecture.md](architecture.md) |
| Prototype, 15 | three working apps, tested: [CONTRIBUTING.md](../CONTRIBUTING.md) |
| Social impact, 15 | [impact.md](impact.md) |
| Sustainability, 10 | no cost per user, open code: [impact.md](impact.md) |

## Questions to expect

- **Did you make all this during the hackathon?** The apps, yes. Our models existed before, and [DISCLOSURE.md](../DISCLOSURE.md) says so.
- **The problem says local languages. Where are Doteli and Tharu?** Not here yet. No model we have knows them, and a wrong guess in a child's own language does harm. The tools are separate, so a language can be added when its speakers have checked it.
- **Have students used it?** Not yet. [validation.md](validation.md) says what we will test, and what would make us drop a part.
- **Google Lens does this.** It needs internet, sends the page to Google, does not read Nepali aloud word by word, does not listen, and keeps nothing to practise. Ours works in a classroom without a connection.
- **May children use Habre?** Not under Google's present terms, which is why an adult has to add a key and why one switch removes him: [teacher.md](teacher.md).
- **Does it mark children?** No. The model learned from adults, so it only encourages.
