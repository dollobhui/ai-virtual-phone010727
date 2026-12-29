// Run with node scripts/check-sounds.cjs. No account, device or API access.
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const assert = require("node:assert/strict");
const values = new Map();
const played = [];
const kv = {
  kvGet: key => values.get(key),
  kvSet: (key, value) => values.set(key, value),
  kvRemove: key => values.delete(key),
};
class AudioContext {
  state = "running";
  createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
  createOscillator() {
    return { frequency: {}, connect: node => node, start() { played.push(this.frequency.value); }, stop() {} };
  }
  createBufferSource() {
    return { connect: node => node, start() { played.push(this); }, stop() { this.stopped = true; } };
  }
  async decodeAudioData() { return {}; }
}
const js = ts.transpileModule(fs.readFileSync(__dirname + "/../lib/sound-effects.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const sounds = {};
vm.runInNewContext(js, {
  exports: sounds, require: () => kv, AudioContext, Blob, atob, CustomEvent,
  window: { AudioContext, dispatchEvent() {} }
});
async function test() {
  const { playSound, startRingtone, saveSoundConfig, saveSoundFile, resetSoundFile, previewSound } = sounds;
  saveSoundConfig("send", { on: false });
  playSound("send");
  startRingtone()();
  assert.equal(played.length, 0);
  playSound("receive");
  playSound("receive");
  assert.equal(played.length, 2);
  await previewSound("send", new AbortController().signal);
  assert.equal(played.length, 3);
  await assert.rejects(saveSoundFile("send", { size: 1024 ** 2 + 1 }), /1MB/);
  values.set("sound_data_ringtone_v1", "data:audio/wav;base64,AA==");
  const stop1 = startRingtone(), stop2 = startRingtone();
  await new Promise(setImmediate);
  assert.equal(played.length, 4);
  const ring = played.at(-1);
  assert.equal(ring.loop, true);
  stop1(); stop1();
  assert.ok(!ring.stopped);
  stop2();
  assert.ok(ring.stopped);
  resetSoundFile("ringtone");
  startRingtone()();
  assert.equal(played.length, 4);
  console.log("PASS: mute, preview, throttling, upload limit, shared ringtone, cleanup, reset");
}
test().catch(e => { console.error(e); process.exitCode = 1; });
