"use client";

import { useEffect, useState } from "react";
import { ChristmasEvent } from "./christmas/christmas-event";
import { ItemActions } from "./diary/item-actions";
import { Envelope, LetterPaper, waxFor } from "./diary/envelope";
import { Chips, Desk, Who } from "./diary/desk";
import { loadCharacters } from "@/lib/character-storage";
import { isKvHydrated, kvGet, kvSet } from "@/lib/kv-db";
import { replyDue } from "@/lib/exchange-diary";
import { notifyDue } from "@/lib/time-capsule";
import { Anniversary, Card, armCardPushes, deliverCards, loadAnniversaries, loadCards, openCard, saveAnniversaries, askLetter, daysUntil, isChristmasCard } from "@/lib/holiday-cards";

function Letter({ card, onClose }: { card: Card; onClose: () => void }) {
  const [open, setOpen] = useState(Boolean(card.opened));
  const name = loadCharacters().find(c => c.id === card.characterId)?.name ?? "TA";
  return (
    <div className="env-overlay" role="dialog" aria-modal="true" aria-label={card.title}>
      <div className="env-overlay-body">
        {!open ? (
          <Envelope name={name} wax={waxFor(card.characterId)} note="点火漆拆信" animate
            caption={`${name} 寄来一封信`} onOpen={() => { openCard(card.id); setOpen(true); }} />
        ) : (
          <LetterPaper heading={card.badge ? `${card.title}（${card.badge}）` : card.title} date={card.date} stamp={card.icon} sign={name}>{card.text}</LetterPaper>
        )}
        <div className="env-actions">
          <button type="button" className="env-btn is-quiet" onClick={onClose}>{open ? "收好，返回" : "晚点再拆"}</button>
        </div>
      </div>
    </div>
  );
}

/** 这次打开应用期间选了“晚点再拆”的信，不再反复弹出 */
const later = new Set<string>();

export function HolidayCardHost() {
  const [card, setCard] = useState<Card>();
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!isKvHydrated()) return;
      replyDue();
      notifyDue();
      await deliverCards();
      if (active && !document.hidden) setCard(current => current ?? loadCards().find(c => !c.opened && !c.removed && !later.has(c.id) && !isChristmasCard(c) && !c.id.includes(":ask:")));
    };
    const first = window.setTimeout(check, 3000);
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return card ? <Letter key={card.id} card={card} onClose={() => { later.add(card.id); setCard(undefined); }} /> : null;
}

export function HolidayCardApp({ onBack }: { onBack: () => void }) {
  const characters = loadCharacters();
  const [id, setId] = useState(characters[0]?.id ?? "");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [list, setList] = useState(loadAnniversaries);
  const [repeat, setRepeat] = useState<NonNullable<Anniversary["repeat"]>>("year");
  const [push, setPush] = useState("");
  const [viewing, setViewing] = useState<Card>();
  const [tab, setTab] = useState<"信箱" | "纪念日">("信箱");
  const [auto, setAuto] = useState(() => kvGet("journal-auto-cards") === "1");
  const [asking, setAsking] = useState(false);
  const [xmas, setXmas] = useState(false);
  const request = async () => {
    setAsking(true); setPush("");
    try { await askLetter(id); setViewing(loadCards().filter(c => c.characterId === id && c.id.includes(":ask:")).at(-1)); } catch (e) { setPush(e instanceof Error ? e.message : "没写成，请重试"); }
    finally { setAsking(false); }
  };
  const cards = loadCards().filter(c => !c.removed && c.characterId === id && !isChristmasCard(c)).reverse();
  const update = (next: typeof list) => { saveAnniversaries(next); setList(next); };
  const who = (cid: string) => characters.find(c => c.id === cid)?.name ?? "TA";

  return (
    <Desk title="节日卡片" hint="节日里的心意" onBack={onBack}>
        <Chips label="分类" options={["信箱", "纪念日"] as const} value={[tab]} onPick={setTab} />
        <label className="diary-switch">
          <span><b>节日和纪念日自动寄信</b><small>开启后会调用日记 API，补寄近三天的来信</small></span>
          <input type="checkbox" role="switch" checked={auto} onChange={e => { setAuto(e.target.checked); kvSet("journal-auto-cards", e.target.checked ? "1" : "0"); }} />
        </label>
        <button type="button" className="env-btn is-quiet" onClick={() => setXmas(true)}>圣诞来信</button>
        {xmas && <ChristmasEvent onClose={() => setXmas(false)} />}
        <Who disabled={asking} value={id} onChange={v => { setId(v); setName(""); setDate(""); setPush(""); }} />
        {tab === "信箱" ? (<>
        <button type="button" className="env-btn" disabled={!id || asking} onClick={request}>{asking ? "TA 正在写…" : "现在就讨一封信"}</button>
        {!cards.length && <div className="env-card"><p>还没有信。可以向 TA 讨一封，或开启自动寄信。</p></div>}
        <div className="env-list">
          {cards.map(c => (
            <div key={c.id} className="env-item">
              <Envelope name={who(c.characterId)} wax={waxFor(c.characterId)} opened={c.opened}
                note={c.opened ? "再读一遍" : "还没拆"} caption={`${c.icon} ${c.title}，${c.date}`} onOpen={() => setViewing(c)} />
              <ItemActions kind="card" characterId={c.characterId} id={c.id} onChange={() => setList(loadAnniversaries())} />
            </div>
          ))}
        </div>
        </>) : (<>
        <div className="env-desk">
        <input placeholder="名称，如：我的生日" value={name} onChange={e => setName(e.target.value)} />
        <input type="date" aria-label="日期" value={date} onChange={e => setDate(e.target.value)} />
        <select aria-label="重复方式" value={repeat} onChange={e => setRepeat(e.target.value as typeof repeat)}>
          <option value="year">每年（周年）</option><option value="month">每月</option><option value="days">每 100 天和第 520 天</option><option value="once">只这一次</option>
        </select>
        <button type="button" className="env-btn" disabled={!id || !name.trim() || !date} onClick={() => { update([...loadAnniversaries(), { id: crypto.randomUUID(), characterId: id, name: name.trim(), date, repeat }]); setName(""); }}>添加</button>
        </div>
        {list.filter(a => a.characterId === id).sort((x, y) => (daysUntil(x) ?? 999) - (daysUntil(y) ?? 999)).map(a => {
          const n = daysUntil(a);
          return (
            <div key={a.id} className="env-card">
              <p><b>{a.name}</b>，{n === null ? "已经过去" : n === 0 ? "就是今天" : `还有 ${n} 天`}</p>
              <small>{a.date}，和{who(a.characterId)}</small>
              <ItemActions kind="anniversary" characterId={a.characterId} id={a.id} onChange={() => setList(loadAnniversaries())} />
            </div>
          );
        })}
        <button type="button" className="env-btn is-quiet" disabled={push === "预约中…"} onClick={async () => { if (!window.confirm("为所有单聊角色预约未来 30 天的节日和纪念日通知？将使用现有离线推送服务和聊天 API。")) return; setPush("预约中…"); setPush(await armCardPushes()); }}>预约未来 30 天的离线通知</button>
        </>)}
        {push && <p role="status">{push}</p>}
      {viewing && <Letter card={viewing} onClose={() => setViewing(undefined)} />}
    </Desk>
  );
}
