# Next session: make it simpler and more fun (Dec 12, 2026)

Paste this file's path into a fresh Claude Code session opened in `C:\Users\mondo\brennan-vs-everybody`.

## The goal (Jr.'s words, after two real playtests)
A 5-year-old understands every game in seconds; a room of 30–40-year-olds laughs and yells at each other.
Players said: "too confusing", "3, 2, 1, start and you don't know what's going on", "I'm literally pressing random buttons".
Keep: the game-show vibe, the sound effects, the sarcasm.

## Do these, in this order (biggest win first)
1. **Every game teaches itself in the first 5 seconds of play.** A big pulsing arrow or hand on the exact thing to press, plus one 3–5-word line ("TAP HERE TO RUN"). It disappears after the first correct action. Start with Pack, Custody and Elevator (people were lost there).
2. **Trust (finale):** a full-screen grid of big faces for Brennan to pick from (no side sheet). Bigger, simpler HELP/STEAL buttons. Words only, no numbers.
3. **Arena: wilder, and Brennan can see.** More things flying, bigger knockback, screen shake. Zoom the camera out on Brennan's phone. Don't change who wins or the scoring rules.
4. **Bribes feel sneaky.** A dramatic "📩 SECRET OFFER" takeover on the bribed phone with a fake "nothing to see here" cover screen, and longer time to decide.
5. **Deal bubbles above heads** on results: short speech bubbles ("I took the money") over whoever did what. Name tags already show "+points" during results (`StageScene.setPointTags`).

## How to work (proven last night)
- Branch/worktree: `.claude/worktrees/night` (branch `night`). Test server: port **3391**. Never touch port **3390** while phones are connected (`netstat -ano | grep ":3390 " | grep ESTABLISHED`).
- Test server: `PORT=3391 BVE_DATA_DIR=<scratch dir> BVE_AI=0 BVE_GIFT_DONE=1 BVE_DEV_ORDER=race,signal,maze,pack,pass,custody,elevator,stack,arena,trust node server/index.js`
- Build `node scripts/build.mjs`; tests `npm test` (110); full 5-player harness ~14 min: `TV=1 BASE=http://localhost:3391 OUT=<name> node scripts/shoot.mjs full --players=5` (exits 2 on any console error; screenshots in `shots/<name>/`).
- Deploy to the LAN game: in the main checkout `git merge --ff-only <sha>`, `node scripts/build.mjs`, restart `node server/index.js`. Public hosting: push to the GitHub repo; Render redeploys on its own.
- Instructions live in `shared/teach.js` (rewritten in plain words on Dec 12). Rules, scoring and who wins must not change.
