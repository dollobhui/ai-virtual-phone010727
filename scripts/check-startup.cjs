// Run with node scripts/check-startup.cjs. No browser or user data required.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(name, globals = {}) {
  const source = fs.readFileSync(`${__dirname}/../lib/${name}.ts`, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, ...globals });
  return exports;
}

async function checkHydration() {
  let pauses = 0, reads = 0;
  class Dexie {
    version() { return { stores: () => { this.entries = this.table; } }; }
    table = {
      async toArray() {
        if (++reads === 1) throw Error("test read failure");
        return Array.from({ length: 801 }, (_, i) => ({ key: String(i), value: "old" }));
      },
      async put() {}, async delete() {}
    };
  }
  const kv = load("kv-db", {
    require: () => ({ default: Dexie }), localStorage: { length: 0 },
    window: { setTimeout(resume) {
      if (++pauses === 1) {
        kv.kvRemove("800");
        kv.kvSet("799", "new");
      }
      resume();
    } }
  });
  await kv.hydrateKvDb();
  assert.equal(kv.isKvHydrated(), false);
  assert.match(kv.getKvHydrationError().message, /test read failure/);
  await Promise.all([kv.hydrateKvDb(), kv.hydrateKvDb()]);
  assert.equal(kv.isKvHydrated(), true);
  assert.equal(reads, 2);
  assert.equal(pauses, 2);
  assert.equal(kv.kvGet("799"), "new");
  assert.equal(kv.kvGet("800"), null);
  assert.equal(kv.kvEntries().length, 800);
}

async function checkTheme() {
  let opens = 0, transactions = 0, closes = 0;
  const keys = [];
  const db = {
    close() { closes++; },
    transaction() {
      transactions++;
      const tx = { objectStore: () => ({ get(id) {
        assert.equal(typeof tx.oncomplete, "function");
        keys.push(id);
        return { result: id === "missing" ? undefined : { id, dataUrl: id } };
      } }) };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    }
  };
  const types = load("theme-types");
  const theme = load("theme-storage", {
    window: {}, indexedDB: {},
    require: name => ({
      "@/lib/theme-types": types, "./kv-db": { registerKvMigration() {} },
      "./idb-open": { async openIndexedDbAtLeast() { opens++; return db; } }
    })[name]
  });
  const profile = types.normalizeThemeProfile({
    wallpaperAssetId: "wall", wallpaperLibrary: ["wall", "unused"],
    fontAssetId: "font", dockSkinAssetId: "dock", activeIconSchemeId: "a",
    iconSchemes: [{ id: "b", iconSkins: { chat: "unused-icon" } },
                  { id: "a", iconSkins: { chat: "active", theme: "active" } }]
  });
  const ids = theme.collectDesktopAssetIds(profile);
  assert.deepEqual([...ids], ["wall", "font", "dock", "active"]);
  assert.ok(theme.collectThemeAssetIds(profile).includes("unused-icon"));
  await theme.getThemeAssetMap([]);
  const map = await theme.getThemeAssetMap([...ids, "missing", "wall"]);
  assert.deepEqual(Object.keys(map), [...ids]);
  assert.deepEqual(keys, [...ids, "missing"]);
  assert.deepEqual([opens, transactions, closes], [1, 1, 1]);
}

Promise.all([checkHydration(), checkTheme()]).then(() => console.log("PASS: startup KV and theme reads"));
