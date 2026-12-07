// 同じ単品をまとめる：まとめた単品の一覧（名前を変える・1つ外す・解く）と、まとめる候補。
// 候補は「同じ店・同じ日に平均単価が同じだった商品」と「名前が同じでコードだけ違う商品」。まとめるのは人が決める
import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { useSql } from '../data/useSql';
import { changeGroups } from '../data/show';
import { addGroup, candSql, candidates, itemKey, loadDismissed, loadGroups, removeGroup, removeMember, renameGroup, saveDismissed, type Cand, type Group } from '../lib/groups';
import { levelAmounts } from '../lib/search';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import { toast } from './toast';

const MAXC = 40;

export function Groups({ onClose, onPickInTable }: { onClose: () => void; /** 表でチェックを出して、商品を選ぶ（スワイプしなくても始められるように） */ onPickInTable: () => void }) {
  const ds = useApp((s) => s.ds)!;
  const unit = useApp((s) => s.v.unit);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [no, setNo] = useState(loadDismissed);
  const amt = useMemo(() => levelAmounts(ds)[3], [ds]);
  const cq = useSql([candSql()], ([r]) => r, [ds]);
  // 候補は、今の集計用の表（まとめを当てたあと）から出す。データが入れ替わった直後は、古い結果を出さない
  const cands = useMemo(() => (cq.data && cq.fresh && !cq.loading ? candidates(cq.data, ds, amt, no) : null), [cq.data, cq.fresh, cq.loading, ds, amt, no]);
  const where = (c: number) => { const [cn, l] = ds.levels[2][c], [ln, d] = ds.levels[1][l]; return `${ds.levels[0][d][0]} › ${ln} › ${cn}`; };

  const apply = async (next: Group[] | string, msg: string) => {
    if (typeof next === 'string') { setErr(next); return false; }
    const before = loadGroups();
    setBusy(true); setErr('');
    try {
      await changeGroups(next);
      toast(msg, () => { changeGroups(before).then(() => toast('元に戻しました')).catch((e: unknown) => toast(`戻せませんでした：${e instanceof Error ? e.message : e}`)); });
      return true;
    } catch (e) { setErr(`反映できませんでした：${e instanceof Error ? e.message : e}`); return false; } finally { setBusy(false); }
  };
  const dismiss = (c: Cand) => { const s = new Set(no); s.add(c.key); saveDismissed(s); setNo(s); toast('候補から外しました', () => { const t = new Set(loadDismissed()); t.delete(c.key); saveDismissed(t); setNo(t); }); };
  const made = ds.groups ?? [];

  return (
    <Shell titleId="grt" title={<h2 id="grt">同じ単品をまとめる</h2>} sub="コードや産地がちがうだけの商品を、分析では1つの単品として扱う" onClose={onClose} busy={busy}>
      <p className="grn">まとめた単品は、表・グラフ・売り切れのすべてで1つの商品として数えます。取り込んだデータは変えないので、いつでも解けます。表で商品の名前を<b>左へスワイプ</b>するか、下のボタンから、好きな商品を選んでまとめられます。</p>
      <div className="grb grt"><button disabled={busy} onClick={onPickInTable}>表で商品を選んでまとめる</button></div>
      {err && <p className="err" role="alert">{err}</p>}

      <section className="grs">
        <h3>まとめた単品<small>{made.length}件</small></h3>
        {!made.length && <p className="mut">まだありません</p>}
        {made.map((g) => (
          <details key={g.cls + '|' + g.name} className="grg">
            <summary><b>{g.name}</b><small className="gmk">まとめ {g.members.length}</small><span>{where(ds.levels[3][g.id][1])}・{money(amt[g.id] || 0, unit)}</span></summary>
            <ul>
              {g.members.map(([n, c]) => (
                <li key={c + '|' + n}><span>{n}<small>{c}</small></span>
                  <button disabled={busy} onClick={() => void apply(removeMember(loadGroups(), g.cls, g.name, itemKey(n, c)), g.members.length <= 2 ? `「${g.name}」を解きました` : `「${n}」を「${g.name}」から外しました`)}>外す</button></li>
              ))}
            </ul>
            <div className="grb">
              <button disabled={busy} onClick={() => { const to = prompt('まとめた単品の名前', g.name); if (to != null) void apply(renameGroup(loadGroups(), g.cls, g.name, to), `名前を「${to.trim()}」に変えました`); }}>名前を変える</button>
              <button disabled={busy} onClick={() => void apply(removeGroup(loadGroups(), g.cls, g.name), `「${g.name}」を解きました（元の${g.members.length}つの商品に戻しました）`)}>まとめを解く</button>
            </div>
          </details>
        ))}
      </section>

      <section className="grs">
        <h3>まとめる候補<small>{cands ? `${cands.length}件` : ''}</small></h3>
        <p className="mut">同じクラスの中で、同じ店・同じ日に平均単価（金額÷数量）が同じだった商品と、名前が同じでコードだけ違う商品です。別の商品がたまたま同じ値段のこともあるので、名前を見て、まとめるものだけ残してください。</p>
        {cq.error && <p className="err">候補を出せませんでした：{cq.error}</p>}
        {!cands && !cq.error && <p className="mut">調べています…</p>}
        {cands && !cands.length && <p className="mut">候補はありません</p>}
        {cands?.slice(0, MAXC).map((c) => <CandCard key={c.key} c={c} where={where(c.cls)} unit={unit} busy={busy} onNo={() => dismiss(c)}
          onGo={(ids, name) => apply(addGroup(loadGroups(), ds, ids, name), `${ids.length}件を「${name.trim()}」にまとめました`)} />)}
        {cands && cands.length > MAXC && <p className="mut">ほか{cands.length - MAXC}件（上のものをまとめるか外すと、続きが出ます）</p>}
      </section>
    </Shell>
  );
}

function CandCard({ c, where, unit, busy, onGo, onNo }: { c: Cand; where: string; unit: 'k' | 'y'; busy: boolean; onGo: (ids: number[], name: string) => Promise<boolean>; onNo: () => void }) {
  // はじめのチェック：3つまでの候補はすべて。それより多い候補は、いちばん売れている商品と名前が同じものだけ
  // （値段がたまたま同じだけの別の商品を、まとめてしまわないように。残りは名前を見て選ぶ）
  const [on, setOn] = useState<Set<number>>(() => {
    if (c.items.length <= 3) return new Set(c.items.map((x) => x.id));
    const nm = (s: string) => s.normalize('NFKC').replace(/\s+/g, ''), top = nm(c.items[0].name);
    const same = c.items.filter((x) => nm(x.name) === top).map((x) => x.id);
    return new Set(same.length >= 2 ? same : []);
  });
  const [name, setName] = useState(c.items[0].name);
  const why = [c.days > 0 ? `同じ日に同じ単価：${c.days}日${c.up != null ? `（${Math.round(c.up).toLocaleString()}円）` : ''}` : '', c.sameName ? '名前が同じ' : ''].filter(Boolean).join('・');
  const id = 'grc' + c.items[0].id;
  return (
    <div className="grc">
      <p className="grw"><span>{where}</span><b>{why}</b></p>
      <ul>
        {c.items.map((x) => (
          <li key={x.id}>
            <label><input type="checkbox" checked={on.has(x.id)} onChange={() => setOn((s) => { const t = new Set(s); if (t.has(x.id)) t.delete(x.id); else t.add(x.id); return t; })} />
              <span>{x.name}{x.group ? <small className="gmk">まとめ</small> : <small>{x.code}</small>}</span><em>{money(x.amt, unit)}</em></label>
          </li>
        ))}
      </ul>
      <form className="grf" onSubmit={(e) => { e.preventDefault(); if (!busy) void onGo(c.items.filter((x) => on.has(x.id)).map((x) => x.id), name); }}>
        <label htmlFor={id}>名前</label>
        <input id={id} value={name} maxLength={40} autoComplete="off" enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={busy || on.size < 2}>まとめる</button>
        <button type="button" className="no" disabled={busy} onClick={onNo}>候補から外す</button>
      </form>
    </div>
  );
}
