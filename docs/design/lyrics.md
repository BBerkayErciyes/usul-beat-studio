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

## 7. The model: local and free

Decided on 2026-12-30: no paid API. The model runs on the same computer as the studio, costs nothing for each text and sends nothing. An
earlier version of this section compared an API; it is in the history of this file.

**What fits.** The laptop has 15.2 GB of memory and a graphics card with 4 GB. The containers of the studio take about 3 GB, and 4 GB
stay free as a rule. That leaves about 8 GB for Windows, the browser and the model together, so the model may take 2 to 3 GB of memory next
to what it puts on the card.

| Model, 4 bits | License | Memory, card included | Next to the studio |
| --- | --- | --- | --- |
| Qwen3.5 4B | Apache 2.0 [6] | about 3.5 GB, estimated from a file of 2.7 GB [6] | Yes, **first to try** |
| Gemma 4 E2B | Apache 2.0 [4] | 4 GB [9] | Yes |
| Gemma 4 E4B | Apache 2.0 [4] | 5.5 to 6 GB [9] | Only with most programs closed |
| Gemma 4 12B | Apache 2.0 [4] | 7 to 8 GB [9] | No |

Both families name many languages, neither publishes a number for Turkish alone in the pages that were read.

**Speed, measured once** on this laptop with a model that was already installed (TranslateGemma 4B, 4 bits, through Ollama), without the
studio, while another program used the card:

| | Tokens per second | Memory |
| --- | --- | --- |
| Half on the card | 19 | 3.5 GB, of it 1.7 GB on the card |
| Processor only | 11 | 2.9 GB |

The first load took a minute, later ones a few seconds. A line is 12 to 15 tokens, so 24 candidate lines take about 20 to 35 seconds.
Three rounds stay below two minutes. That is usable for four versions of a marked line and slow for a whole song. While a song renders, both
share the processor, so a suggestion waits until the song is ready.

**Turkish: an honest view.** Expect weak drafts.

- TurkBench tests 27 open models in Turkish. Gemma 3 with 12 and 27 billion parameters reached 71 and 73, models of 7 to 9 billion
  between 44 and 65, with 2 billion or less between 27 and 39 [7]. A model of 4 billion is not in it and probably lies between the
  last two groups. It has no creative writing, and the newer models of the table above are not in it
- Models tuned for Turkish are no way out: in Cetvel, with 33 open models, they were generally behind general ones [10]
- The model of the speed test was asked twice for a hook of four lines on night and loneliness, 8 to 10 syllables, with rhyme. Seven
  of eight lines had the right length. But three lines had a wrong form (such as *her şeyi dolmuş* instead of *doldurmuş*), and all were worn
  pictures of fog, stars and night, closer to a school poem than to rap. This is a translation model and only two answers, so it shows
  what to look for and not how good the models of the table are
- No source was found that measures rap or rhyme in Turkish

What code can repair: length and rhyme, by asking for more lines and throwing away what does not fit. What it cannot repair: wrong
grammar, clichés, no wordplay, no point of view. So the feature is worth building only as **a help with single lines**, such as other
endings that rhyme or a shorter version of a line. "Write my song" would disappoint, and is not offered.

**How it is connected.** The person installs a program that runs models, for example Ollama [8], and picks a model there. The studio does not
download one and works without it. Requests go from the backend to an address on this computer only, never from the page. The model leaves the
memory right after the answer, because other work on this laptop needs it. The demo has no suggestions: a download of 3 GB in a page is
not reasonable.

**Recommendation.** Do not build it yet. First the test of step 2 below, half an hour of listening and reading. If fewer than a third of the
lines are usable for Berkay, stop there and keep the counter, which already helps and needs no model.

## 8. How it would be built

1. **Measure.** A page next to the song: one line for each bar, with syllables, rhyme level and the scheme in the margin. Text stays in the
   browser, like the voice. No model
2. **Compare.** Qwen3.5 4B and Gemma 4 E2B, a download of 3 to 5 GB each [5], ten requests, five beats of different styles. The code
   removes what does not fit. Berkay marks each line as usable or not, without knowing which model wrote it. Also written down: share of
   lines that fit at the first attempt, time, and free memory with the studio running. Limit, set before the test: a third usable
3. **Suggest.** Only if step 2 is worth it. The person marks lines, and gets four versions for them. A line that was written by hand is never
   changed. Behind an interface like the audio model, with two settings, local and none, and none is the default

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
- Is the download of two models for step 2 all right, and when is the laptop free for it?
- Swearing is a part of the genre. Allow it, as a choice that is off at first? Proposed: yes, and never hate against groups
- Who judges the flow? The numbers in section 3 need somebody who raps

## 9. Sources

1. [PhonologyBench](https://arxiv.org/abs/2404.02456), 2024, English only
2. [Turkish phonology](https://en.wikipedia.org/wiki/Turkish_phonology), [syllabification](https://elon.io/grammar/turkish/writing/syllabification)
3. [Turkish Lyric Intelligence v2](https://huggingface.co/datasets/mustafakemal0146/Turkish-Lyric-Intelligence-v2), CC BY-NC-SA 4.0, read only as a page, not downloaded
4. [Gemma 4](https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/), sizes and license
5. [Tags and sizes of Qwen3.5](https://ollama.com/library/qwen3.5/tags)
6. [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B), license and languages;
   [file size](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF)
7. [TurkBench](https://arxiv.org/html/2601.07020v2), 2026
8. [Ollama](https://ollama.com), runs models on the own computer
9. [Memory for Gemma 4](https://unsloth.ai/docs/models/gemma-4), memory and card together
10. [Cetvel](https://aclanthology.org/2026.eacl-long.46), 2026
