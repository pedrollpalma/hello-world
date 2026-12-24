---
name: verify
description: Verify the Tetris game end-to-end in a real browser. Use after any change to index.html, script.js or style.css, before saying the change works, and when asked to test, check or screenshot the game.
---

# Verify the Tetris game

The game is static files with no build step or server. The driver opens
`index.html` in headless Chromium, plays it with real key presses and clicks,
and checks the result.

1. Run it from the repository root:

   ```bash
   node .claude/skills/verify/verify.js
   ```

   It prints PASS/FAIL per check, exits 1 if any failed, and prints the folder
   holding the screenshots. If `playwright` is not found, ask before installing
   it (`npm install --no-save playwright && npx playwright install chromium`).

2. Open the screenshots and look at them: `playing`, `paused`, `game-over`,
   `narrow`. Check that the overlay covers the board only when paused or
   over, text is readable, and nothing overlaps or is cut off. The script
   cannot judge this.

3. If you changed or added behaviour the driver does not cover, add a check to
   `verify.js`. Confirm it fails without your change and passes with it.

4. Report what ran, which checks failed, and whether each failure is from your
   change. To tell, run the driver on the code before your change. Never weaken
   or delete a check just to get a pass.

## Driving the game

- `game` is a top-level `const`, so `page.evaluate(() => game.score)` works,
  but `window.game` is undefined.
- Pieces are random. Set `game.active` or `game.board` for a known position,
  then act through the keyboard, as a player would.
- Set `game.dropInterval = 1e9` so gravity cannot move a piece mid-check.
- Losing window focus pauses the game.
