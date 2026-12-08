// 読み込み（ZIP の展開・CSV の読み取り・表の組み立て）を画面と別の流れで行う。画面が固まらないように
import { readFiles, buildDataset, appendWithAudit, type Dataset } from './importer';
import type { ImportAudit } from '../lib/coverage';

export type ImportReq = { files: File[]; prev: Dataset | null };
export type ImportMsg = { k: 'msg'; msg: string } | { k: 'done'; ds: Dataset; audit?: ImportAudit } | { k: 'err'; msg: string; empty?: boolean };

const post = (m: ImportMsg, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr);

self.onmessage = async (e: MessageEvent<ImportReq>) => {
  try {
    const { recs, names, cover } = await readFiles(e.data.files, (msg) => post({ k: 'msg', msg }));
    if (!recs.length) { post({ k: 'err', msg: '売上の行が見つかりませんでした', empty: true }); return; }
    post({ k: 'msg', msg: '表を組み立てています…' });
    const r = e.data.prev ? appendWithAudit(e.data.prev, recs, names, cover) : { ds: buildDataset(recs, names, cover), audit: undefined };
    const ds = r.ds;
    post({ k: 'done', ds, audit: r.audit }, Object.values(ds.facts).map((a) => a.buffer as ArrayBuffer));
  } catch (err) {
    post({ k: 'err', msg: err instanceof Error ? err.message : String(err) });
  }
};
