"use client";

import { useEffect, useRef, useState } from "react";
import { loadAlbum, removeAlbumItem, type AlbumItem } from "@/lib/character-album";
import { Chips, Desk, Who } from "./desk";
import { loadCharacters } from "@/lib/character-storage";
import { FRAMES, POSES, STICKERS, W, canvas, takePhoto } from "@/lib/photo-booth";
import { remember } from "@/lib/keepsake-items";
import { buildReport, reportHistory } from "@/lib/keepsakes";

async function share(url: string, name: string) {
  const file = new File([await (await fetch(url)).blob()], name, { type: "image/jpeg" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
}

export function KeepsakeApp({ mode, onBack }: { mode: "booth" | "report"; onBack: () => void }) {
  const characters = loadCharacters();
  const [id, setId] = useState(characters[0]?.id ?? "");
  const [frame, setFrame] = useState<keyof typeof FRAMES>("灰烬");
  const [pose, setPose] = useState(POSES[0]);
  const [stickers, setStickers] = useState<string[]>(["💗"]);
  const [me, setMe] = useState("");
  const [image, setImage] = useState("");
  const [memory, setMemory] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const character = characters.find(c => c.id === id);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState<number | null>(null);
  function resetReport() {
    setMonth(null); setImage(""); setMemory(""); setStatus("");
  }
  const history = useRef<{ id: string; rows: ReturnType<typeof reportHistory> } | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof buildReport>>>();
  const [failed, setFailed] = useState(false);
  const selected = result?.characterId === id ? result : undefined;
  const stats = selected?.year === year ? selected : undefined;
  useEffect(() => {
    if (mode !== "report" || !id) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    async function calculate() {
      try {
        if (history.current?.id !== id) history.current = { id, rows: reportHistory(id) };
        const next = await buildReport(id, year, history.current.rows, signal);
        if (!signal.aborted) setResult(next);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    const timer = setTimeout(calculate, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [mode, id, year]);
  const peak = Math.max(1, ...(stats?.months ?? []));
  const [album, setAlbum] = useState<AlbumItem[]>([]);
  const [photo, setPhoto] = useState<AlbumItem>();
  useEffect(() => {
    if (mode !== "booth" || !id) return;
    let active = true;
    loadAlbum(id).then(items => { if (active) setAlbum(items); })
      .catch(() => { if (active) setStatus("相册读取失败"); });
    return () => { active = false; };
  }, [mode, id]);

  async function shoot() {
    if (!character) return;
    const { item, saved } = await takePhoto(id, pose, frame, stickers, me);
    setPhoto(item); setImage(item.url);
    if (saved) setAlbum(list => [item, ...list]);
    setStatus(saved ? "已存进相册" : "相册写入失败，请手动保存");
  }

  async function report() {
    if (!character || !stats) return;
    const r = stats;
    if (!r.total && !r.songCount && !r.moments.length) throw new Error(`${year} 年还没有记录`);
    const lines: [string, number][] = [
      [`我和${character.name}的 ${year}`, 56],
      [`聊天 ${r.days} 天，共 ${r.total} 条消息`, 36],
      ["每月消息数", 44], ...[0, 6].map(i => [r.months.slice(i, i + 6).map((n, j) => `${i+j+1}月 ${n}`).join("   "), 30] as [string, number]),
      ["常说的词", 44], ...r.words.map(([w, n]): [string, number] => [`${w} × ${n}`, 32]),
      ["一起听过、播放或分享过的歌", 44], ...(r.songs.length ? r.songs.map(([s, n]): [string, number] => [`${s}（${n} 次）`, 32]) : [["还没有记录", 32] as [string, number]]),
      ["重要时刻", 44], ...r.moments.map((m): [string, number] => [m, 30]),
    ];
    const { c, g } = canvas(120 + lines.reduce((s, [, size]) => s + size * 2, 0), "#e8e5de");
    g.textAlign = "center"; g.textBaseline = "middle";
    let y = 60;
    for (const [text, size] of lines) {
      g.fillStyle = size >= 44 ? "#371e1e" : "#33312f";
      g.font = `${size}px sans-serif`;
      g.fillText(text, W / 2, y + size, W - 80);
      y += size * 2;
    }
    setImage(c.toDataURL("image/jpeg", 0.9));
    setMemory(lines.map(([t]) => t).join("；"));
  }

  async function run() {
    setBusy(true); setStatus("");
    try { await (mode === "booth" ? shoot() : report()); }
    catch (e) { setStatus(e instanceof Error ? e.message : "生成失败"); }
    finally { setBusy(false); }
  }

  return (
    <Desk title={mode === "booth" ? "合照机" : "关系年报"} hint={mode === "booth" ? "和 TA 拍一张大头贴" : "这一年聊过、听过的"} onBack={onBack}>
        <Who value={id} disabled={busy} onChange={v => { setId(v); resetReport(); setYear(new Date().getFullYear()); setPhoto(undefined); setAlbum([]); }} />
        {selected && <Chips label="年报年份" options={selected.years.map(String)} value={[String(year)]} onPick={v => { if (+v !== year) { resetReport(); setYear(+v); } }} />}
        {mode === "report" && id && !stats && <p role="status">{failed ? "年报读取失败，请切换年份或角色重试" : `正在整理 ${year} 年的记录…`}</p>}
        {stats && <>
        <div className="env-card env-stats">
          <span><b>{stats.days}</b>聊天天数</span><span><b>{stats.total}</b>条消息</span><span><b>{stats.songCount}</b>首歌</span>
        </div>
        <div className="env-card">
          <p><b>{year} 的十二个月</b> {month !== null && <small>{month + 1} 月 · {stats.months[month]} 条</small>}</p>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 110 }}>
            {stats.months.map((n, i) => <button type="button" onClick={() => setMonth(i)} aria-pressed={month === i} aria-label={`${i + 1} 月 ${n} 条`} style={{ flex: 1, padding: 0, minWidth: 0, border: 0, background: "transparent", color: month === i ? "#9e2b2f" : "inherit", textAlign: "center" }}>
              <span style={{ display: "block", height: Math.round(n / peak * 90), background: n === peak ? "#9e2b2f" : "#b7a98f" }} />
              <small>{i + 1}</small>
            </button>)}
          </div>
        </div>
        {stats.words.length > 0 && <div className="env-card">
          <p><b>常说的词</b></p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12 }}>
            {stats.words.map(([w, n]) => <span key={w} style={{ overflowWrap: "anywhere", fontSize: 13 + Math.round(n / stats.words[0][1] * 17) }}>{w}<small> {n}</small></span>)}
          </div>
        </div>}
        {stats.songs.length > 0 && <div className="env-card">
          <p><b>一起听过、播放或分享过的歌</b></p>
          {stats.songs.map(([s, n], i) => <p key={s}>{i + 1}. {s}<small>（{n} 次）</small></p>)}
        </div>}
        {stats.moments.length > 0 && <div className="env-card">
          <p><b>重要时刻</b></p>
          {stats.moments.map((m, i) => <p key={i} style={{ borderLeft: "2px solid #9e2b2f", paddingLeft: 10 }}>{m}</p>)}
        </div>}

        </>}
        {mode === "booth" && <div className="ks-collage"><b>Together</b></div>}
        {mode === "booth" && <div className="env-desk">
          <span className="env-hint">相框</span>
          <Chips label="相框" options={Object.keys(FRAMES) as (keyof typeof FRAMES)[]} value={[frame]} onPick={setFrame} />
          <span className="env-hint">姿势</span>
          <Chips label="姿势" options={POSES} value={[pose]} onPick={setPose} />
          <span className="env-hint">贴纸</span>
          <Chips label="贴纸" options={STICKERS} value={stickers} onPick={s => setStickers(v => v.includes(s) ? v.filter(x => x !== s) : [...v, s])} />
          <input placeholder="我的外貌（如：短发、戴眼镜）" value={me} onChange={e => setMe(e.target.value)} />
        </div>}
        <button type="button" className="env-btn" disabled={busy || !character || (mode === "report" && !stats)} onClick={run}>{busy ? "生成中…" : mode === "booth" ? "拍一张" : "生成年报"}</button>
        {album.length > 0 && <div className="env-chips" aria-label="合照相册">
          {album.map(item => <button key={item.id} type="button" disabled={busy} aria-pressed={photo?.id === item.id}
            onClick={() => { setImage(item.url); setPhoto(item); setStatus(""); }}>
            <img width={56} loading="lazy" src={item.url} alt={item.pose} />
          </button>)}
        </div>}
        {status && <p role="status">{status}</p>}
        {image && <>
          <img src={image} alt="生成结果" style={{ width: "100%" }} />
          <button type="button" className="env-btn" onClick={() => share(image, `${mode}-${year}.jpg`)}>分享 / 保存</button>
          <button type="button" className="env-btn is-quiet" onClick={async () => {
            await remember(id, mode === "report" ? `report_${year}` : `booth_${photo?.id}`, mode === "report" ? memory : `${new Date(photo!.at).toLocaleDateString("zh-CN")} 我和对方拍了一张“${photo!.pose}”合照`);
            setStatus("已记入记忆");
          }}>记入记忆</button>
          {photo && album.includes(photo) && <button type="button" disabled={busy} className="env-btn is-quiet" onClick={async () => {
            if (!window.confirm("从相册删除这张合照？")) return;
            setBusy(true);
            try {
              await removeAlbumItem(photo.id);
              setAlbum(list => list.filter(x => x.id !== photo.id));
              setImage(""); setPhoto(undefined); setStatus("");
            } catch { setStatus("删除失败"); } finally { setBusy(false); }
          }}>删除合照</button>}
        </>}
    </Desk>
  );
}
