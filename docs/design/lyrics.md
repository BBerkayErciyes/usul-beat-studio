# Turkish rap lyrics for a beat

Step 1 of section 8 is built: counting and comparing, without a model. The rest is a design. Facts about other products were read on 2026-12-30, those of section 7 on 2027-01-02. Sources are in section 9.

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

## 7. The model: a free API or this computer

Updated on 2027-01-02. The rule is still: it costs nothing. On 2026-12-30 only a local model was considered, now free API tiers are compared
with it. The pages of the services were read on 2027-01-02, and their limits change often.

**Recommendation: Cloudflare Workers AI, with Gemma 4 26B first and gpt-oss-120b second, both tried in step 2 of section 8.** It is the
only free service that was found which says plainly that it does not train on the content, has enough room for this use, and stops with an
error instead of a bill [11, 12]. Its models are about six to thirty times larger than what fits on the laptop, which then stays free for the studio. What speaks against
it: the topic and the lines leave the computer, an account and a token are needed, and the free amount can change at any time.

### Free API tiers

| | Free amount | What happens with the text | Verdict |
| --- | --- | --- | --- |
| **Cloudflare Workers AI** | 10,000 neurons a day, 300 requests a minute. Above that an error [11, 13] | Not used for training, not kept after the request [12] | **Recommended** |
| Groq | 100 requests and 200,000 tokens a day for gpt-oss-120b, from other sites: the page of Groq shows these numbers for its paid plan only [14] | Not kept by default. Logs against misuse for up to 30 days. The page that was read says nothing about training [15] | Second choice, same large model |
| Google Gemini | Not published, only shown in the account [16]. Other sites report 20 requests a day for Flash and 500 for Flash-Lite | Used to improve products, people may read it. "Do not submit sensitive, confidential, or personal information" [17] | No: unpublished lyrics would be given away |
| OpenRouter | 20 requests a minute, 50 a day, 1000 a day after buying 10 dollars of credit [18] | Depends on the company behind each model, and some may train on it | No: another rule for each model |
| Cerebras | None any more: 5 dollars for 30 days, after a payment method is added [19] | not read | No |
| Mistral | "no API usage" in the free mode [20] | not read | No |

**How far 10,000 neurons go**, calculated from the price table [11], not measured. One request asks for 24 candidate lines, about 700 tokens
in and 600 out:

| Model | Neurons for one request | Requests a day | If it also thinks, 1000 to 2000 tokens more |
| --- | --- | --- | --- |
| Gemma 4 26B A4B | 23 | about 430 | about 130 to 200 |
| gpt-oss-120b | 63 | about 160 | about 50 to 75 |

One marked line needs one to three requests. Both are enough for one person.

### A model on this laptop

The laptop has 15.2 GB of memory and a graphics card with 4 GB. The studio takes about 3 GB and 4 GB stay free as a rule, so a model may take 2 to 3 GB
next to what it puts on the card. That is a model with about 4 billion parameters, 4 bits:

| Model | License | Memory, card included | Next to the studio |
| --- | --- | --- | --- |
| Qwen3.5 4B | Apache 2.0 [6] | about 3.5 GB, estimated from a file of 2.7 GB [6] | Yes |
| Gemma 4 E2B | Apache 2.0 [4] | 4 GB [9] | Yes |
| Gemma 4 E4B | Apache 2.0 [4] | 5.5 to 6 GB [9] | Only with most programs closed |
| Gemma 4 12B | Apache 2.0 [4] | 7 to 8 GB [9] | No |

Measured once on 2026-12-30 with TranslateGemma 4B, half of it on the card: 19 tokens per second, 3.5 GB. Without the card 11. So 24 lines take
20 to 35 seconds, and a song that is being rendered has to wait or makes it slower.

### Side by side

| | Free API (Cloudflare) | This laptop |
| --- | --- | --- |
| Turkish | Better chance: large models lead in Turkish tests | Weak. Models of 2 billion and less reached 27 to 39 points in TurkBench, 7 to 9 billion 44 to 65, Gemma 3 with 27 billion 73 [7] |
| Speed | Not measured | 20 to 35 s for 24 lines |
| Load on the laptop | None | 3.5 to 4 GB, and the processor or the card |
| Privacy | Text goes to Cloudflare, not kept | Nothing leaves |
| Works without internet | No | Yes |
| Can disappear | Yes, a free tier is a gift | No |
| Setup | Account and token | Install a program, download 3 GB |

**An honest view of the Turkish.** TurkBench and Cetvel [7, 10] have no creative writing, and no source was found that measures Turkish rap or rhyme. Gemma 4 26B
is not in the tests that were read. The one trial so far, eight lines of the 4B translation model, had the right length in seven lines, but three
wrong word forms and only worn pictures of fog, stars and night. A larger model makes fewer wrong forms, whether its lines are good is
open. Code repairs length and rhyme. It can't repair clichés, missing wordplay or a missing point of view. So the feature stays
**a help with single lines**, and "write my song" is not offered.

### How it would be connected

- Behind one interface with three settings: none (the default), Cloudflare, local. The studio works without it
- The backend calls the service, never the page. Token and account number are in `.env` like the other secrets, and never in git, logs or the page.
  The token gets the two Workers AI permissions and nothing else
- Sent are only the topic, the mood, the marked lines, and the numbers for syllables and rhyme. Not sent: the song, the voice, the other lyrics
- The page says before the first request that these lines go to Cloudflare. Nothing is sent without a press of the button
- When the free amount is used up, the page says so and until when (00:00 UTC). No second service is asked instead
- The Cloudflare account stays on the free plan. Then there is nothing that could be billed
- The demo has no suggestions: a token in a public page would belong to everybody

## 8. How it would be built

1. **Measure.** A page next to the song: one line for each bar, with syllables, rhyme level and the scheme in the margin. No model
2. **Compare.** Gemma 4 26B and gpt-oss-120b on Cloudflare, with a script and no page. Ten requests, five beats of different styles. The code
   removes what does not fit. Berkay marks each line as usable or not, without knowing which model wrote it. Also written down: the share of
   lines that fit at the first attempt, seconds, and neurons. Limit, set before the test: a third usable. If both fail, stop there and keep
   the counter. A local model is tried only if the lines must not leave the computer, because it starts with the weaker Turkish
3. **Suggest.** Only if step 2 is worth it. The person marks lines, and gets four versions for them. A line that was written by hand is never
   changed. Behind the interface of section 7

For each suggestion: ask for more lines than needed, measure all, keep those with the right count and rhyme, ask again only for the missing
ones with the numbers that were wrong, stop after three rounds and show the best with a mark. A text that does not fit is
shown as such, never hidden.

Tests for steps 1 and 3 need no model: words with a known count, pairs with a known level, and a made-up model that answers wrong.

The recipe of a song does not change, and a text never changes the beat.

**Step 1 as built** (`web/src/lyrics`, 2026-12-30). It works in the studio and in the demo, and sends nothing.

- One text field for each part of the song, one line for each bar, so that writing, pasting and undo work as in any editor. Intro and outro
  have none. A line after the last bar is named, not cut
- Changed on 2027-01-02: the text is kept only when somebody presses Save, and belongs to the saved song (`lyrics.json` in its folder, the storage
  of the browser in the demo). Before a new song replaces unsaved text, the page asks. A new song with the same style, seed and length can take the
  text of a saved one with a button, and also a text that the browser kept by itself before this change. It can be downloaded
- An ending is only cut off when both words have it: *karanlık / yarattık* stays level 3, *gidiyorum / biliyorum* is judged as
  *gid / bil*. Participles such as *-an* are not on the list, because *duman* and *zaman* would lose their rhyme. *da*, *mi* and the like count as
  a part of the word before
- Not countable: digits, signs, words without a vowel, words in capitals, and words with q, w or x. A foreign word in Turkish letters
  is counted by its vowels, which can be wrong
- Not built: half time or groove as a reason for another range, and short lines where the beat pauses. The song file does not say
  where that is

**Step 2 as made** (2027-01-02). A script outside the repository, no part of the app. Both models get the same ten requests: a verse and a hook for
five beats, with topic, mood, syllables and AABB. Each answer has several quatrains, the code of step 1 picks the one that fits best, and up to three
rounds ask again. The page shows the quatrains shuffled and without the model. Only topics written for this test are sent.

- The first try failed: with the default settings both models used the whole answer for thinking, so almost no lines came. Thinking is now off,
  or as low as the model allows
- Requests that think can cost twenty times more than the table in section 7 says. The script sets the highest price of each request aside and
  stops at 8,000 neurons a day

**Questions for Berkay**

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
11. [Workers AI, prices](https://developers.cloudflare.com/workers-ai/platform/pricing/), free amount and neurons for each model
12. [Workers AI, use of data](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
13. [Workers AI, limits](https://developers.cloudflare.com/workers-ai/platform/limits/)
14. [Groq, limits](https://console.groq.com/docs/rate-limits). For the free plan: [LuciQA](https://luciqa.com/blog/groq-free-tier-rate-limits/), December 2026
15. [Groq, your data](https://console.groq.com/docs/your-data)
16. [Gemini API, limits](https://aistudio.google.com/docs/rate-limits). Reported numbers: [aifreeapi.com](https://www.aifreeapi.com/en/posts/gemini-api-rate-limits-per-tier)
17. [Gemini API, terms](https://aistudio.google.com/docs/terms), unpaid services
18. [OpenRouter, limits](https://openrouter.ai/docs/api-reference/limits)
19. [Cerebras, limits](https://inference-docs.cerebras.ai/support/rate-limits)
20. [Mistral, usage and limits](https://docs.mistral.ai/deployment/ai-studio/tier)
