// 最初の画面：CSV / ZIP を選んで読み込む（データは端末の中だけに保存）
import { useRef, useState } from 'react';
import { runImport } from '../data/importRun';
import { toast } from './toast';
import { saveDataset } from '../data/persist';
import { showData } from '../data/show';
import { useApp } from '../state/store';
import { useBack } from './useBack';
import { BACK } from '../lib/back';

export function ImportScreen({ onClose }: { onClose?: () => void }) {
  // 足すのは、取り込んだままのデータ（まとめを当てる前）に対して
  const prev = useApp((s) => s.raw);
  // 追加（前のデータに足す）か、置き換え（前のデータは消える）か
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inp = useRef<HTMLInputElement>(null);
  // 端末の「戻る」で閉じる（読み込み中は閉じない。最初の画面では閉じる先がない）
  useBack(!!onClose && !busy, () => onClose?.(), BACK.importer);

  async function go(files: File[]) {
    if (!files.length) return;
    setBusy(true); setErr(''); setMsg('読み込みを始めます…');
    try {
      const add = !!prev && mode === 'add';
      const { ds, audit } = await runImport(files, add ? prev! : null, setMsg);
      // 集計用の表を作って確かめ、端末へ保存できてから、表と画面を切り替える。どこかで失敗したら、前のまま（食い違いを作らない）
      setMsg('集計の準備をしています…');
      await showData(ds, async () => {
        try { await saveDataset(ds); } catch (e) { throw new Error(`端末に保存できませんでした（空き容量を確かめてください）：${e instanceof Error ? e.message : e}`); }
      });
      // ブラウザに、保存したデータを勝手に消さないよう頼む（Safari などは使わないと消すことがある）
      navigator.storage?.persist?.().catch(() => undefined);
      onClose?.();
      if (add) {
        const old = new Set(prev!.dates.map((d) => d.ymd)), nd = ds.dates.filter((d) => !old.has(d.ymd));
        const ns = ds.stores.filter((x) => !prev!.stores.includes(x));
        // 差し替えたもの：新しいファイルの期間に入る、前のデータの店×日。金額が変わったかも知らせる（古い CSV で戻していないか気づけるように）
        const k = (x: number) => Math.round(x / 1000).toLocaleString() + '千円';
        const rp = audit && audit.replacedDays ? `・${audit.replacedDays}店日を差し替え（${audit.before === audit.after ? `金額は同じ ${k(audit.after)}` : `前 ${k(audit.before)} → 今 ${k(audit.after)}`}）` : '';
        toast(`${nd.length ? `${nd.length}日分（${nd[0].label}〜${nd[nd.length - 1].label}）を追加` : '新しい日はありません'}${ns.length ? `・${ns.join('、')}店を追加` : ''}${rp}`);
      } else toast(`${ds.dates.length}日分・${ds.stores.length}店を読み込みました`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); setMsg(''); }
  }

  return (
    <div className="imp">
      <h1>店別 時間帯売上</h1>
      <p>時間帯別売上の CSV（または CSV をまとめた ZIP）を選んでください。ZIP は「まとめのフォルダ／店コードのフォルダ／ファイル.csv」の形にしてください（フォルダ名を店コードとして読み取ります）。フォルダが1段だけの ZIP は、店を取り違えないよう受け付けません。</p>
      <p className="note">データはこの端末の中だけに保存され、外へ送られることはありません。</p>
      {prev && (
        <div className="impcur">
          <p>いま入っているデータ：<b>{prev.dates[0]?.label}〜{prev.dates[prev.dates.length - 1]?.label}</b>（{prev.dates.length}日・{prev.stores.map((x) => x + '店').join('、')}）</p>
          <div className="seg" role="radiogroup" aria-label="読み込み方">
            <button role="radio" aria-checked={mode === 'add'} aria-pressed={mode === 'add'} onClick={() => setMode('add')}>追加する</button>
            <button role="radio" aria-checked={mode === 'replace'} aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>置き換える</button>
          </div>
          <p className="note">{mode === 'add' ? '前のデータに足します。新しいファイルが含む期間（店ごと・最初の日〜最後の日）は、前のデータを丸ごと新しいファイルに入れ替えます（訂正した CSV で消えた商品が残らないように）。' : '前のデータは消えて、選んだファイルだけになります。'}</p>
        </div>
      )}
      <input ref={inp} type="file" accept=".zip,.csv" multiple hidden onChange={(e) => go([...(e.target.files || [])])} />
      <button className="big" disabled={busy} onClick={() => inp.current?.click()}>{busy ? '読み込み中…' : 'ファイルを選ぶ'}</button>
      <p className="prog" aria-live="polite">{msg}</p>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="note">共有の端末で使うときは、使い終わったら「⋯」→「保存したデータを消す」で消してください（URL を開けば誰でも見られるため）。</p>
      {onClose && !busy && <button className="link" onClick={onClose}>閉じる</button>}
    </div>
  );
}
