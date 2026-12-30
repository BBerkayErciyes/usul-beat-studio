# Turkish rap lyrics for a beat

Step 1 of section 8 is built: counting and comparing, without a model. The rest is a design. Facts about other products were read on 2026-12-30, sources are in section 9.

## 1. What it is for

A song of the studio has no words. The person who raps over it could get a draft that fits the bars: right length, rhymes where the
beat expects them, and a flow that can be said at this tempo. The draft is a start for writing, not a finished text.

Not in scope: singing or speaking the text, translating, copying a style of somebody (section 6).

**Main idea:** a language model proposes, plain code measures. Counting syllables and finding rhymes is where language models are weak: in
a benchmark of 2024, for English, they were 45 points behind people at counting syllables and 17 at finding rhymes [1]. In Turkish both
can be computed from the spelling. So the model never has to be trusted with either.

## 2. What the beat gives

All of it is known already, from the recipe and the parts of the song:

| From the beat | Used for |
| --- | --- |
| Sections with their bars (hook 8, verse 16, bridge) | Number of lines. One line is one bar |
| Tempo, and whether the snare is on 3 (half time) or on 2 and 4 | Syllables for each bar |
| Groove: straight, swing, triplets | Which flow is offered first |
| Bars where the beat pauses or answers (`gaps`, `answer_bars`) | Short lines, or none |
| Style | Words for the mood in the request, such as calm or tense |

The intro and the outro stay empty.

## 3. Syllables for each bar

A bar of 4/4 lasts 240 / BPM seconds. The table is arithmetic, not a rule of taste:

| Tempo | One bar | 8 syllables | 12 (triplets) | 16 (every 16th) |
| --- | --- | --- | --- | --- |
| 90 BPM (boom bap) | 2.67 s | 3.0 per second | 4.5 | 6.0 |
| 124 BPM (phonk) | 1.94 s | 4.1 | 6.2 | 8.3 |
| 142 BPM (drill, trap) | 1.69 s | 4.7 | 7.1 | 9.5 |
| 170 BPM (hard) | 1.41 s | 5.7 | 8.5 | 11.3 |

A line also needs a place to breathe, so a full bar of 16ths is the exception. Proposed start values, to be corrected by somebody who
raps them:

| Flow | Below 110 BPM | 110 to 150 BPM | Above 150 BPM |
| --- | --- | --- | --- |
| Calm | 7 to 9 | 5 to 7 | 4 to 6 |
| Normal | 10 to 12 | 7 to 10 | 6 to 8 |
| Dense | 13 to 15 | 10 to 13 | 8 to 10 |

Two bars that rhyme should differ by one syllable at most. The hook takes the lower half of its range and repeats lines.

**Counting.** Each Turkish syllable has exactly one vowel [2], so the vowels (a, e, ı, i, o, ö, u, ü, and those with a circumflex) are the
count. What needs care:

- Spoken forms: *gidiyorum* has 4 syllables, *gidiyom* 3. Count what is written, and let the text use the spoken spelling
- Numbers, abbreviations and foreign words: written as they are said, or the line is marked as not countable
- Lower case with Turkish rules: *I* becomes *ı* and *İ* becomes *i*. The standard function of most languages gets this wrong

## 4. Rhyme

Compared from the end of the line backwards, by code:

| Level | Meaning | Example |
| --- | --- | --- |
| 0 | Nothing | *kapı / deniz* |
| 1 | Same last vowel | *sokak / duvar* |
| 2 | Same last vowel and what follows | *duman / zaman* |
| 3 | The vowels of the last two or more syllables are the same, consonants may differ | *karanlık / yarattık* |

- **The suffix trap.** Turkish puts the same endings on many words, so *-yorum / -yorum* or *-da / -da* rhymes always and says little.
  Classical verse calls the repeated part *redif* and looks for the rhyme before it. The same is done here: a small list of common
  endings is cut off first, and only what is left is judged. The list makes mistakes, so the result is a hint and never blocks a text
- **The same word twice** is no rhyme. In a hook it is allowed as a repeat
- **Schemes:** AABB, ABAB, AAAA for each four bars, chosen by the person. Internal rhyme (the same vowels in the middle of the bar)
  is shown when it happens and never demanded
- Level 3 across several words is the one that rap uses most and that models miss most, so candidates are sorted by it

## 5. Flow

A line of text says nothing about where its syllables fall. A first version stays simple: the bar has 16 places (12 for triplets), the
syllables are spread over them, and the last stressed syllable of the line falls on beat 4 or, as a choice, on beat 3. Turkish
usually stresses the last syllable of a word, with known exceptions such as place names and some endings.

The page can show that as a row under each line, and light it up while the beat plays, with the clock of the player. That is enough to
try a line with the voice. A real flow comes from the person, and a wrong picture of it is worse than none: it can be hidden.

## 6. No imitation of real artists

- There is no field for an artist, and the request to the model says to write for the mood, never "like" somebody
- Names of artists in the topic are refused by a short list and, more important, by the instruction. A list alone never is complete
- No training or tuning on lyrics: they are protected works. The one public data set of Turkish lyrics that was found is under
  a NonCommercial license and does not say who allowed the texts [3], so it fails the data policy (ADR 0006) twice
- No example lines of real songs in the instruction. Examples are written for this project
- A model can still repeat a known line. Code cannot prove that it did not. The page says so, and tells the person to search for a line
  that sounds familiar before publishing
- Output of a model is not used to train anything, as everywhere in this project

## 7. Local model or API

This laptop has a graphics card with 4 GB, and 15 GB of memory that the browser and the containers share.

| | Local model | API |
| --- | --- | --- |
| Example | Gemma 4 E2B or E4B, Apache 2.0 [4] | Claude Sonnet 5.6 or Opus 5.6 |
| Fits here | E2B is a download of at least 4.6 GB, E4B 6.6 GB [5]: more than the card holds, so part of it runs on the processor | Yes |
| Cost | No price per text. Electricity, the download, and memory while it runs | See below |
| Speed | Not measured. A model that does not fit on the card is slow | Not measured. Seconds to a minute is expected |
| Turkish | Weaker, see below | Better expected, not proven for rap |
| Privacy | Nothing leaves the computer | Topic and draft leave it. Not used for training without permission, deleted within 30 days, with exceptions [6] |
| Works offline, in the demo | Offline yes, demo no | Neither: a key in a public page can be read by everybody |
| Changes | A file that stays the same | Models are retired, the same request gives another text |
| For a commercial product | License of the model has to be kept | Needs a key on the server, a limit for each user and a contract about the data |

**Quality: what is known.** No source measures Turkish rap, so this is indirect:

- TurkBench tests 27 open models in Turkish. Gemma 3 with 12 and 27 billion parameters reached 71 and 73, models of 7 to 9 billion
  between 44 and 65, with 2 billion or less between 27 and 39 [7]. It has no creative writing. The size that fits here is at the weak end
- With 6 GB, models of 7 to 8 billion parameters run on a laptop card in 4 bits. A Turkish version of one was not always better than a
  general one [8]
- Anthropic publishes 97 to 99.6% of the English score for its larger models in most of the 14 languages it lists. Turkish is not among
  them, and the page asks to test other languages [9]
- Both kinds fail at counting. Because of section 1 this matters less, but a model that misses more often needs more attempts

**Cost of the API.** Prices for a million tokens [10], and an estimate for one song: three rounds, together 10,000 tokens in and 18,000
out, thinking included. The token numbers are an assumption, Turkish has to be counted first.

| Model | In | Out | One song, estimated | 100 songs |
| --- | --- | --- | --- | --- |
| Claude Haiku 5.5 | $0.10 | $0.50 | $0.01 | $1 |
| Claude Sonnet 5.6 | $2 | $10 | $0.20 | $20 |
| Claude Opus 5.6 | $4 | $20 | $0.40 | $40 |

There is no free tier, the smallest purchase is $5. Other providers were not compared; the interface below does not depend on one.

**Privacy.** A text about one's own life is personal. With an API the page has to say before the first request what is sent, to whom, and
how long it is kept. Zero retention needs an agreement, and Opus 5.6 is one of the models that keep data for 30 days by rule [6]. Style, tempo
and bars are harmless, the topic is not. Seed, song and voice are never sent.

**Recommendation.** Neither one first, but the measuring code of sections 3 and 4: it is useful alone, for a text that the person writes,
costs nothing, runs in the browser and in the demo, and sends nothing. Then one blind comparison (section 8) of a small local model and an
API. If the local one is good enough, take it. My expectation is that it is not on this computer, and that Sonnet 5.6 is the first to try:
its price is half of Opus, and it is not on the list of models with a fixed retention.

## 8. How it would be built

1. **Measure.** A page next to the song: one line for each bar, with syllables, rhyme level and the scheme in the margin. Text stays in the
   browser, like the voice. No model
2. **Compare.** Ten requests, the same for each model, five beats of different styles. The code removes what does not fit. Berkay ranks the
   rest without knowing which model wrote it. Also written down: share of lines that fit at the first attempt, time, real cost
3. **Suggest.** Only if step 2 is worth it. The person marks lines, and gets four versions for them. A line that was written by hand is never
   changed. Behind an interface like the audio model, so that local, API and none are three settings, and none is the default

For each suggestion: ask for more lines than needed, measure all, keep those with the right count and rhyme, ask again only for the missing
ones with the numbers that were wrong, stop after three rounds and show the best with a mark. A text that does not fit is
shown as such, never hidden.

Tests for steps 1 and 3 need no model: words with a known count, pairs with a known level, and a made-up model that answers wrong.

The recipe of a song does not change, and a text never changes the beat.

**Step 1 as built** (`web/src/lyrics`, 2026-12-30). It works in the studio and in the demo, and sends nothing.

- One text field for each part of the song, one line for each bar, so that writing, pasting and undo work as in any editor. Intro and outro
  have none. A line after the last bar is named, not cut
- The text belongs to style, seed and length. Another tempo or other sounds keep it, and an edited song shows it too. It is in the storage of
  the browser and can be downloaded
- An ending is only cut off when both words have it: *karanlık / yarattık* stays level 3, *gidiyorum / biliyorum* is judged as
  *gid / bil*. Participles such as *-an* are not on the list, because *duman* and *zaman* would lose their rhyme. *da*, *mi* and the like count as
  a part of the word before
- Not countable: digits, signs, words without a vowel, words in capitals, and words with q, w or x. A foreign word in Turkish letters
  is counted by its vowels, which can be wrong
- Not built: half time or groove as a reason for another range, and short lines where the beat pauses. The song file does not say
  where that is

**Questions for Berkay**

- Is step 1 useful without suggestions? It decides whether step 2 follows
- May a topic leave the computer at all? If not, only the local way is left
- Swearing is a part of the genre. Allow it, as a choice that is off at first? Proposed: yes, and never hate against groups
- Who judges the flow? The numbers in section 3 need somebody who raps

## 9. Sources

1. [PhonologyBench](https://arxiv.org/abs/2404.02456), 2024, English only
2. [Turkish phonology](https://en.wikipedia.org/wiki/Turkish_phonology), [syllabification](https://elon.io/grammar/turkish/writing/syllabification)
3. [Turkish Lyric Intelligence v2](https://huggingface.co/datasets/mustafakemal0146/Turkish-Lyric-Intelligence-v2), CC BY-NC-SA 4.0, read only as a page, not downloaded
4. [Gemma 4](https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/), sizes and license
5. [Download sizes](https://ollama.com/library/gemma4)
6. [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention),
   [how long data is stored](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data),
   [training](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training)
7. [TurkBench](https://arxiv.org/html/2601.07020v2), 2026
8. [Open models for Turkish documents on a laptop](https://arxiv.org/pdf/2609.28007), 2026
9. [Multilingual support](https://platform.claude.com/docs/en/build-with-claude/multilingual-support)
10. [Pricing](https://platform.claude.com/docs/en/about-claude/pricing)
