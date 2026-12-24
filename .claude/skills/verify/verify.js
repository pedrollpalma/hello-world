// End-to-end check of the Tetris game. See SKILL.md.
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(__dirname, "../../..");
const shots = fs.mkdtempSync(path.join(os.tmpdir(), "tetris-verify-"));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  let failed = 0;
  const report = (ok, name, detail = "") => {
    if (!ok) failed += 1;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `: ${detail}`}`);
  };
  // Each check starts from a freshly loaded page with a new game running.
  const check = async (name, fn) => {
    try {
      await page.goto(pathToFileURL(path.join(root, "index.html")).href);
      await page.click("#startButton");
      await fn();
      report(true, name);
    } catch (e) {
      report(false, name, e.message.split("\n")[0]);
    }
  };
  const equal = (actual, expected, what) => {
    const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`);
  };
  const place = (type) =>
    page.evaluate((t) => {
      game.dropInterval = 1e9;
      game.active = new Piece(t);
      game.active.pos = { x: 3, y: 5 };
    }, type);
  const state = () =>
    page.evaluate(() => ({
      ...game.active.pos,
      matrix: game.active.matrix,
      filled: game.board.flat().filter(Boolean).length,
    }));
  const overlay = (visible) =>
    page.locator("#overlay").isVisible().then((v) => equal(v, visible, "overlay visible"));
  const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });

  await check("start hides the overlay and draws a piece", async () => {
    await overlay(false);
    await page.evaluate(() => { game.dropInterval = 1e9; game.active.pos.y = 5; });
    await page.waitForFunction(() =>
      boardCtx.getImageData(0, 0, 240, 480).data.some((v) => v > 0));
    await shot("playing");
  });

  await check("gravity moves the piece down", async () => {
    await place("T");
    await page.evaluate(() => { game.dropInterval = 100; });
    await page.waitForFunction(() => game.active.pos.y > 6);
  });

  for (const [key, dx, dy] of [
    ["ArrowLeft", -1, 0], ["a", -1, 0], ["ArrowRight", 1, 0], ["d", 1, 0],
    ["ArrowDown", 0, 1], ["s", 0, 1],
  ]) {
    await check(`${key} moves the piece`, async () => {
      await place("T");
      await page.keyboard.press(key);
      const s = await state();
      equal([s.x, s.y], [3 + dx, 5 + dy], "position");
    });
  }

  await check("walls stop the piece", async () => {
    await place("O");
    for (let i = 0; i < 12; i += 1) await page.keyboard.press("ArrowLeft");
    equal((await state()).x, 0, "x at left wall");
    for (let i = 0; i < 12; i += 1) await page.keyboard.press("ArrowRight");
    equal((await state()).x, 8, "x at right wall");
  });

  // Keys come from the README, the page's own text and the key handler.
  const clockwise = [[0, 1, 0], [0, 1, 1], [0, 1, 0]];
  const counter = [[0, 1, 0], [1, 1, 0], [0, 1, 0]];
  for (const [key, want, label] of [
    ["ArrowUp", clockwise, "clockwise"], ["w", clockwise, "clockwise"],
    ["x", clockwise, "clockwise"],
    ["q", counter, "counter-clockwise"], ["z", counter, "counter-clockwise"],
  ]) {
    await check(`${key} rotates ${label}`, async () => {
      await place("T");
      await page.keyboard.press(key);
      equal((await state()).matrix, want, "shape");
    });
  }

  await check("Space hard-drops without restarting the game", async () => {
    await place("O");
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    equal((await state()).filled, 8, "cells on the board");
  });

  await check("completing a line clears it and scores", async () => {
    await place("O");
    await page.evaluate(() => {
      for (const y of [18, 19]) game.board[y] = game.board[y].map((_, x) => (x === 3 || x === 4 ? null : "I"));
    });
    await page.keyboard.press("Space");
    equal((await state()).filled, 0, "cells on the board");
    equal(await page.locator("#score").innerText(), "300", "score");
    equal(await page.locator("#lines").innerText(), "2", "lines");
  });

  await check("P pauses and resumes, with the overlay following", async () => {
    await page.keyboard.press("p");
    await overlay(true);
    await shot("paused");
    await page.keyboard.press("p");
    await overlay(false);
  });

  await check("Resume button hides the overlay", async () => {
    await page.keyboard.press("p");
    await page.click("#resumeButton");
    await overlay(false);
    equal(await page.evaluate(() => game.paused), false, "paused");
  });

  await check("Space on the focused Resume button resumes", async () => {
    await page.keyboard.press("p");
    await page.focus("#resumeButton");
    await page.keyboard.press("Space");
    await overlay(false);
    equal((await state()).filled, 0, "cells on the board");
  });

  await check("losing focus pauses", async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await overlay(true);
  });

  await check("keys do not move the piece while paused", async () => {
    await place("T");
    await page.keyboard.press("p");
    const before = await state();
    for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown", "Space"]) await page.keyboard.press(key);
    equal(await state(), before, "game state");
  });

  await check("game over shows the overlay, and Restart starts clean", async () => {
    await place("O");
    for (let i = 0; i < 25 && (await page.evaluate(() => game.running)); i += 1) {
      await page.keyboard.press("Space");
    }
    await overlay(true);
    equal(await page.locator("#overlayText").innerText(), "Game Over", "overlay text");
    await shot("game-over");
    await page.click("#resumeButton");
    await overlay(false);
    equal((await state()).filled, 0, "cells on the board");
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await check("narrow screen has no sideways scroll", async () => {
    await shot("narrow");
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    if (w[0] > w[1]) throw new Error(`content is ${w[0]}px wide in a ${w[1]}px window`);
  });

  report(errors.length === 0, "no page errors", errors.join("; "));
  await browser.close();
  console.log(`\n${failed} failed. Screenshots: ${shots}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
