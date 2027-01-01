# Talecast for Stream Deck

Controls [Talecast](https://github.com/Purzifal/talecast), the audiobook and ebook player, from a Stream Deck, and shows what is playing.

**To install:** download `com.talecast.deck.streamDeckPlugin` from [Releases](https://github.com/Purzifal/talecast-stream-deck/releases) and double-click it. Then drag what you want from **Talecast** in the Stream Deck list.

It needs Stream Deck 7.1 or newer on Windows, and Talecast on the same PC. It finds Talecast by itself. The keys are grey while Talecast is closed.

## Keys

| Key | What it does |
|---|---|
| Play or pause | Shows the cover. If no book is open, it carries on with the last one. |
| Back 15 seconds, Forward 30 seconds | Moves in the book |
| Previous chapter, Next chapter | Changes chapter |
| Volume up, Volume down | Hold to keep going |
| Mute | Shows the volume |
| Speed | The next speed, for audiobooks |
| Who is reading | Changes between the audiobook and your voices |

## Dials (Stream Deck +)

| Dial | Turn | Press |
|---|---|---|
| Place in the book | 10 seconds a step | Play or pause |
| Chapters | Changes chapter | Play or pause |
| Volume | 2% a step | Mute |
| Speed dial | Changes speed, for audiobooks | Back to 1x |

Touching the strip above a dial plays or pauses. On Volume it mutes.

## What it connects to

Only Talecast, at `127.0.0.1:7890` on this PC. Nothing goes to the internet. If you changed `port` in Talecast's `settings.json`, change it at the top of `plugin.js` too.

## Changing it

`com.talecast.deck.sdPlugin` is the whole plugin: `plugin.js` does the work, `manifest.json` lists the keys and dials, and `layouts` places things on the touch strip. There is nothing to build. `pack.ps1` makes the file to install.

## Licence

Free for everyone, with public source code, and never for sale. You may use, change and share it, at home or at work, if
you never charge for it, keep the source public under the same licence, and link back here. See the [licence](LICENSE).
Version 0.1.0 was released under the GPL 3.0.

It is not made or endorsed by Elgato or Corsair.
