# Ranking model

Orders seeds by what one listener liked before, so that the promising ones are heard first. This is the pipeline only. No model
has been trained on real ratings, and there is no number about its quality here, because there is none yet.

## 1. What it is not

- **Not a part of the generator.** It lives in `ml/`. Worker, backend and page do not import it, a test checks this, and a song
  is the same with and without it. It prints a list of seeds for a person.
- **Not a judgement of quality.** One person rates, so it is a taste.
- **Not an audio model.** It knows the notes and the choices of a song, not how it sounds.

## 2. Data

`ratings.json`, the export of the studio ([ratings.md](ratings.md)). A rating holds the recipe, and the recipe gives the notes again,
so nothing else is needed. Ratings of another song version are left out and counted: the same recipe is another song there. The
file stays outside of the repository.

## 3. Features

About 25 numbers and 10 names for each song, written by the same code that writes the song, without rendering:

- Choices: style, length, tempo, groove, mode, swing, the sound of each layer, mix
- First hook: hits per bar of each drum, kicks off the beat, share of hats in rolls, change of hat velocity, 808 notes, their length,
  pitch and slides, melody notes, number of tracks
- Form: parts, beat switch, share of bars with a kick

The seed itself is not a feature.

## 4. Model

Logistic regression with a pull to zero. With some hundred ratings and about 60 columns a larger model would learn the ratings by
heart, and this one can be read: `train` prints the ten things that count most. No randomness, so the same export gives the same model.

## 5. Evaluation

- Cross-validation with five parts. Songs of one seed share their notes and are always in the same part.
- The strength of the pull is chosen inside of the training part only.
- The result is the share of pairs, one liked and one not, that are in the right order. Guessing gives 50%. The range comes from 1000
  resamplings of the seeds.
- The baseline gives every song the same chance, the share of liked songs.

There are three answers:

| Answer | When | Exit code |
| --- | --- | --- |
| Not enough real data, and what is missing | fewer than 40 liked, 40 disliked or 60 different seeds | 3 |
| Not better than guessing | the range reaches 50%, or the log loss is not below the baseline | 3 |
| Better than guessing, for this listener and this version | otherwise | 0 |

Only the last one writes a model. The limits come from the size of the error: with 40 of each kind, an order at random still
scores between 37% and 63%. They are a minimum and not a promise.

The test asks one question once. Whoever changes features until the answer is good has fitted them to the same ratings, and needs new
ones to know.

## 6. Tests

Listeners made by rules, such as "likes many hats", with some answers at random. They show that a taste is found when it is there, that
random answers are not taken for one, and that copies of a song cannot leak into the test. They are no evidence about real ratings.

## 7. Limits and open questions

- Who rates only what is striking gives a skewed sample. Rating every song that was heard, also the average ones, helps most.
- Always hearing the top of the list narrows the taste. If it is ever used, some seeds should stay random.
- A new song version makes old ratings useless, although most songs hardly change. Comparing the notes instead of the version
  would keep them, and needs a decision.
- Whether it belongs in the page is open, and only worth asking after a real result.
