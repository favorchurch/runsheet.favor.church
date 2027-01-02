# Songs: a song in a window, and the filters in the header row (issue 669)

Rico changed two things on 1 January 2027, after the stamp (Gold Stamp revision 3) was built: the song opens in a
window over the list instead of a third column, and search and filters sit folded in the fixed header row (his words of
21:09, 21:15 and 21:18). Both differ from the stamped pictures on purpose. The pictures of this change are added here later.

## Differences from the stamp, and why

| # | Difference | Reason |
|---|---|---|
| W1 | From 900 px a song, Edit and New song open in a window over the list. The stamp has a panel of 400 px beside the list from 1180, and a page under it. | Asked for by Rico. |
| W2 | The window is 896 px wide and at most 90% of the height, as the song window of the first Runsheet was. Facts and themes are on top, the lyrics at the left, and the charts, the video and Sung at the right. | The first Runsheet's window is the model for size and order. |
| W3 | The head of the window is deep green, as the stamped panel's bar was, on a white body. Every other dialog, also the song window of a service, keeps its light head. | Asked for by Rico on 31 December 2026: the song's bar is green at every width. Under 900 it is the top bar of the song's page. |
| W4 | The list keeps its full width and every column while a song is open. It does not scroll under the window. | There is no third column to make room for. |
| W5 | In the window the original key, BPM, time and CCLI of the form are on one line of four. | The window is twice as wide as the panel. |
| W6 | The line with Find, Key, Tempo, Theme, Sort, Missing and Archived is gone. Find, Filters and New song are in the header row, which stays at the top. The six words are in a box under Filters. | Asked for by Rico. |
| W7 | Filters carries the number of filters that are on. Sort and Find are not counted. | Sort hides no song, and Find shows its own text. |
| W8 | Under 900 the header row leaves out "35 songs · one library for every campus". | It is one row there. From 900 the line is as it was. |
| W9 | On a phone Find is an icon that opens the field over the row. Closed with text in it, the icon has a dot and its name says the text. | One row with targets of 44 px. |
| W10 | Another filter, sort or search starts at the first row of the list. | The header row stays, so a list that kept its place could start with its first rows under it. |

## Where nothing was said

| # | What the build does |
|---|---|
| Q1 | Close, Escape and a click outside leave Edit for the song it was opened from, as Cancel and Back do. One more press closes the song. New song closes to the list. |
| Q2 | A song opened by its link gets the list as the step before it from 900, so Back closes the window. Chrome's own Back button may pass over that step while the person has not yet clicked or typed anything on the page; it then leaves Songs, as it did before. Under 900 it is a page, and Back goes to where the person came from, as before. |
| Q3 | The song window of a service is not changed here. The dialog has the size for it: `size="song"`. |

## Follow-up

- Issue #755: with scrollbars that take up width, a list too short to scroll can shift sideways by the width of a scrollbar when a song opens (`src/v3/styles/v3.css`, `scrollbar-gutter`). Not part of this change.
