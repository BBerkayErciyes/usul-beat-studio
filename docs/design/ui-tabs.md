# New layout of the page: design

Status: waits for a choice. Nothing in the app has changed. The clickable mockups are local (`output/ui-mockup/index.html`), without sound.

**Problem.** One long page holds the form, the song, the voice, the lyrics, the editor, the saved songs and the history. It is not clear
where a task starts.

**In all three:** Generator and Editor are tabs at the top. Brass is always the song that is open, light grey is always a tool. The same
song stays open when the tab changes, and a part that is chosen is chosen everywhere.

| | 1. Four tabs | 2. Songs on the left | 3. Timeline |
| --- | --- | --- | --- |
| Idea | One page for each task, the player stays at the bottom | A list of songs, the open one beside it | The editor is one chart: lyrics, voice, drums and 808 are rows over the same time |
| Lyrics and vocals | One tab together: the text is read while recording | Tabs inside the editor | Rows inside the editor |
| Saved songs | Own tab, with the history | Always visible on the left | A window behind "Open song" |
| Good | Easiest to understand, works on a phone, existing parts only move | Fastest change between songs | The whole song at a glance, closest to a music program |
| Bad | Lyrics and drums are never seen together | Two levels of tabs, 300 pixels less for the editor, crowded on a phone | Hardest at first sight, scrolls sideways on a phone |
| Work | Least | Medium | Most, the chart is new |

**Recommendation: 1.** The complaint is confusion, and this layout has the least on each screen. The timeline of 3 can later become a part
of the Editor tab without moving anything else.

**To settle when it is built:** the address of each tab, so that reload and the back button work; unsaved notes, text and a running
recording when the tab changes; and the space key, which plays except in a text field.
