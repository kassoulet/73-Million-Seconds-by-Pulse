// node tools/musictest.mjs [URL] [--short] [--pictures] : music against picture (musiclib.mjs says how).
//   URL: a live page instead of docs/; WEB=DIR: serve another copy of docs/ (e.g. an older version)
//   --short: start, jumps and pause only; --pictures: only print a fingerprint of the paused picture at each jump time
import { fileURLToPath } from 'url';
import { chiptuneRender, musicTest } from './musiclib.mjs';
const web = fileURLToPath(new URL('../docs', import.meta.url)), playing = `document.getElementById('play').textContent === '⏸'`, press = `document.getElementById('play').click()`;
await musicTest({
  web, root: process.env.WEB, canvas: '#screen', ready: `window.demo && !document.getElementById('start').hidden`,
  render: await chiptuneRender(web, 'vendor/chiptune3/chiptune3.worklet.js', {}),
  modules: [{ file: 'assets/tour2.xm', from: 0, secs: 264 }],
  play: `${playing} || ${press}`, pause: `${playing} && ${press}`, jump: t => `demo.seekTo(${t})`, time: 'demo.time()', playing,
  busy: `!document.getElementById('busy').hidden`, jumps: [5.33, 30.1, 62.7, 88.4, 121.3, 150.05, 190.7, 235.2], long: 200,
  end: { near: 258.5, is: `!(${playing}) && demo.time() === 0` },     // at its end the demo goes back to the first picture and waits
});
