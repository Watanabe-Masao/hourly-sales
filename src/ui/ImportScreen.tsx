// 最初の画面：CSV / ZIP を選んで読み込む（データは端末の中だけに保存）
import { useRef, useState } from 'react';
import { readFiles, buildDataset } from '../data/importer';
import { saveDataset } from '../data/persist';
import { loadIntoDuck } from '../data/duck';
import { useApp } from '../state/store';
import { CsvError } from '../data/csv';

export function ImportScreen({ onClose }: { onClose?: () => void }) {
  const setDs = useApp((s) => s.setDs);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const inp = useRef<HTMLInputElement>(null);

  async function go(files: File[]) {
    if (!files.length) return;
    setBusy(true); setErr(''); setMsg('読み込みを始めます…');
    try {
      const { recs, names } = await readFiles(files, setMsg);
      if (!recs.length) throw new CsvError('売上の行が見つかりませんでした');
      setMsg('表を組み立てています…');
      const ds = buildDataset(recs, names);
      await loadIntoDuck(ds);
      await saveDataset(ds);
      setDs(ds);
      onClose?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); setMsg(''); }
  }

  return (
    <div className="imp">
      <h1>店別 時間帯売上</h1>
      <p>時間帯別売上の CSV（または CSV をまとめた ZIP）を選んでください。店ごとのフォルダに分かれていれば、フォルダ名を店コードとして読み取ります。</p>
      <p className="note">データはこの端末の中だけに保存され、外へ送られることはありません。</p>
      <input ref={inp} type="file" accept=".zip,.csv" multiple hidden onChange={(e) => go([...(e.target.files || [])])} />
      <button className="big" disabled={busy} onClick={() => inp.current?.click()}>{busy ? '読み込み中…' : 'ファイルを選ぶ'}</button>
      {msg && <p className="prog">{msg}</p>}
      {err && <p className="err">{err}</p>}
      {onClose && !busy && <button className="link" onClick={onClose}>閉じる</button>}
    </div>
  );
}
