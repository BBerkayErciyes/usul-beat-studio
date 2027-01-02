# New layout of the page: design

Status: layout 1 was chosen on 2027-01-02 and is built. The mockups were local and had no sound.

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

## As built

- **Address.** `?beat=<id>&tab=edit|words|saved`. The generator has no `tab`. Reload and the back button work.
- **Player.** One bar at the bottom of every page, with the choice between the full song and the loop. On the page Editor the loop is the
  preview of the chosen part with its changes, and it is what the page starts with. The full song never has unsaved changes, and the page
  says so. Changing the page does not stop the song. A saved song that plays on the page Saved does stop.
- **Follow playback.** A choice in the bar of Editor and Lyrics, off at first and kept by the browser. On: when the music comes to another part,
  that part is shown, and the editor also turns to the next bars. Nothing moves while somebody writes a line or holds the mouse down.
  A part or a bar that is chosen by hand stays until the music comes to the next one.
- **Parts.** A click chooses the part on every page. While the song plays it also jumps there, otherwise the next Play starts there.
- **Unsaved notes, text and voice** stay when the page changes. Notes that were not made into a new song are lost when another song takes
  the place of this one: a new one, one from the list, or with the back button. The page asks before. Before a reload the browser asks.
- **Recording.** Leaving the page Lyrics and vocals ends it. The take is kept.
- **Space** plays what the bar shows, except in a text field or on a button.
- **The engine of the editor** starts with the first visit of its page, because it needs much memory, and ends with the song.
- **Small screens.** At 1366x620 the button, the song and the player are seen without scrolling. Below 900 pixels there is one column.
