// 同じ単品をまとめる：表で選んだ商品に名前を付けて、1つの単品にまとめる帯（表の下に出す）。
// 表の名前を左へスワイプ（または 表の設定 →「同じ単品をまとめる」）で開く
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { addGroup, loadGroups } from '../lib/groups';
import { changeGroups } from '../data/show';
import { toast } from './toast';

export function MergeBar({ ids, onDone, onClose, onList }: {
  /** 選んだ商品（選んだ順） */ ids: number[];
  /** まとめ終わった（選んだものを空にする） */ onDone: () => void;
  onClose: () => void;
  /** まとめた単品と候補の一覧を開く */ onList: () => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const [name, setName] = useState('');
  const [typed, setTyped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ok = ids.filter((i) => ds.levels[3][i]);
  // 名前を入れるまでは、最初に選んだ商品の名前を入れておく（そのままでも、書き直してもよい）
  const first = ok.length ? ds.levels[3][ok[0]][0] : '';
  useEffect(() => { if (!typed) setName(first); }, [first, typed]);
  useEffect(() => { setErr(''); }, [ids, name]);
  const names = useMemo(() => ok.map((i) => ds.levels[3][i][0]), [ok.join(), ds]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async () => {
    const before = loadGroups();
    const next = addGroup(before, ds, ok, name);
    if (typeof next === 'string') { setErr(next); return; }
    setBusy(true);
    try {
      await changeGroups(next);
      const nm = name.trim();
      onDone(); setTyped(false); setName('');
      toast(`${ok.length}件を「${nm}」にまとめました`, () => { changeGroups(before).then(() => toast('元に戻しました')).catch((e: unknown) => toast(`戻せませんでした：${e instanceof Error ? e.message : e}`)); });
    } catch (e) {
      setErr(`まとめられませんでした：${e instanceof Error ? e.message : e}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="mgb" role="region" aria-label="同じ単品をまとめる">
      <div className="mgb1">
        <span><b>{ok.length}件</b>を選択中{ok.length < 2 ? '（2つ以上選ぶと、まとめられます）' : `：${names.slice(0, 2).join('、')}${names.length > 2 ? ` ほか${names.length - 2}件` : ''}`}</span>
        <button onClick={onList}>候補・一覧</button>
        <button onClick={onClose}>閉じる</button>
      </div>
      {ok.length >= 2 && (
        <form className="mgb2" onSubmit={(e) => { e.preventDefault(); if (!busy) void go(); }}>
          <label htmlFor="mgbn">まとめた単品の名前</label>
          <input id="mgbn" value={name} maxLength={40} autoComplete="off" enterKeyHint="done" onChange={(e) => { setTyped(true); setName(e.target.value); }} />
          <button type="submit" disabled={busy}>{busy ? '反映しています…' : 'まとめる'}</button>
        </form>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
