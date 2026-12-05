// 商品などを名前・コードで探す。選ぶと、その場で中身のプレビュー（グラフ・中へ・売り切れなどへ進める）
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { levelAmounts, searchNodes } from '../lib/search';
import { money } from '../lib/fmt';
import { Shell } from './Shell';
import type { Node } from '../lib/scope';

const LV = ['部門', 'ライン', 'クラス', '商品'];
const KEY = 'hourly-sales.search';

/** only：探す階層を限る（商品だけ、など） */
export function Search({ onClose, onPick, only, title = '探す' }: { onClose: () => void; onPick: (n: Node) => void; only?: number; title?: string }) {
  const ds = useApp((s) => s.ds)!;
  const [q, setQ] = useState(() => { try { return sessionStorage.getItem(KEY) ?? ''; } catch { return ''; } });
  const dq = useDeferredValue(q);
  const inp = useRef<HTMLInputElement>(null);
  // 枠がパネルへフォーカスした後に、入力欄へ移す
  useEffect(() => { const t = setTimeout(() => { inp.current?.focus(); inp.current?.select(); }, 0); return () => clearTimeout(t); }, []);
  useEffect(() => { try { sessionStorage.setItem(KEY, q); } catch { /* 保存できなくても探せる */ } }, [q]);
  const unit = useApp((s) => s.v.unit);
  const amts = useMemo(() => levelAmounts(ds), [ds]);
  const { hits, more } = useMemo(() => searchNodes(ds.levels, dq, 60, amts, only), [ds, dq, amts]);
  return (
    <Shell titleId="srt" title={<h2 id="srt">{title}</h2>} sub={`${only === 3 ? '商品' : '商品・クラス・ライン・部門'}の名前かコード。よく売れている順（データ全体の金額）`} onClose={onClose}>
      <div className="srq">
        <input ref={inp} type="text" enterKeyHint="search" placeholder="例：みかん　（空白で区切ると両方を含むもの）" aria-label="探す言葉"
          value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) onPick([hits[0].l, hits[0].id]); }} />
        {q && <button className="ib" aria-label="言葉を消す" onClick={() => { setQ(''); inp.current?.focus(); }}>×</button>}
      </div>
      {dq.trim() && <p className="mut srn" aria-live="polite">{hits.length ? `${hits.length + more}件${more ? `（上の${hits.length}件を表示。言葉を足すと絞れます）` : ''}` : '見つかりませんでした。ひらがな・カタカナ、全角・半角は区別しません'}</p>}
      <ul className="srl">
        {hits.map((h) => (
          <li key={h.l + ':' + h.id}>
            <button onClick={() => onPick([h.l, h.id])}>
              <span className="srlv">{LV[h.l]}</span>
              <b>{h.name}</b>
              <em>{money(h.amt, unit)}</em>
              {h.up && <small>{h.up}</small>}
            </button>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
