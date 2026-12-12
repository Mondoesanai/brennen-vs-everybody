# Playing Brennan vs. Everybody

## At home (same Wi-Fi)

1. **Double-click `START SERVER.bat`.** A black window opens, and the game opens in your browser by itself. Keep the black window open while you play; closing it stops the game.
2. **Pick how to play.** Choose **Put it on a TV (everyone plays on phones)** if everyone will look at one big screen (plug the laptop into the TV), or **HOST A GAME** to run it from this computer as a player.
3. **Everyone else scans the QR code** (or types the link) on their phone and picks a nickname. Turn the TV's volume up: the music and crowd play from that screen.

Phones must be on the same Wi-Fi as the computer running the window.

## Anywhere (a permanent link)

The game can be hosted for free on Render, so Brennan can open one web address from anywhere, with no computer left running. That puts the game on the public internet, so nothing has been set up yet. It needs a yes first.

What it takes, once approved:

1. **Put the project on GitHub** (a private repository is fine).
2. **On render.com: New → Blueprint → pick the repository.** The included `render.yaml` sets everything up.
3. **Optional:** add an `ANTHROPIC_API_KEY` in Render's settings to turn on the AI item lab in the Arena. Without it, the game uses its built-in items.

Things to know about the free plan:

- **It falls asleep** after about 15 minutes of no players. The first visit after that takes up to a minute to wake it.
- **It forgets everything when it sleeps.** That includes "the gift message was already shown". After Christmas, set `BVE_GIFT_DONE` to `1` in Render's settings so the message stops appearing.

## Sound credits

The music is by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0. The full list of music and sounds, with licences, is in the game under **Settings → Music & sound credits**, and in `client/audio/manifest.json`.

## The gift message

The "One more thing, Brennan" message shows once, the first time Brennan plays. If you run a test game where someone joins as Brennan, the message gets used up. **Double-click `RESET GIFT MESSAGE.bat`** afterwards and it will show again.
