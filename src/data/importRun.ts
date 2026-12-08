// 読み込みを別の流れ（Worker）で動かす。使えない環境では、画面の流れで少しずつ進める
import { readFiles, buildDataset, appendWithAudit, type Dataset } from './importer';
import type { ImportAudit } from '../lib/coverage';

export type ImportResult = { ds: Dataset; audit?: ImportAudit };
import type { ImportMsg } from './importWorker';

export class EmptyImport extends Error {}

export function runImport(files: File[], prev: Dataset | null, onProgress: (m: string) => void): Promise<ImportResult> {
  let w: Worker;
  try { w = new Worker(new URL('./importWorker.ts', import.meta.url), { type: 'module' }); }
  catch { return onMain(files, prev, onProgress); }
  return new Promise<ImportResult>((ok, ng) => {
    const end = () => w.terminate();
    w.onmessage = (e: MessageEvent<ImportMsg>) => {
      const m = e.data;
      if (m.k === 'msg') onProgress(m.msg);
      else if (m.k === 'done') { end(); ok({ ds: m.ds, audit: m.audit }); }
      else { end(); ng(m.empty ? new EmptyImport(m.msg) : new Error(m.msg)); }
    };
    // Worker そのものが動かなかったとき（古い端末など）は、画面の流れでやり直す
    w.onerror = (e) => { e.preventDefault(); end(); onMain(files, prev, onProgress).then(ok, ng); };
    w.postMessage({ files, prev });
  });
}

async function onMain(files: File[], prev: Dataset | null, onProgress: (m: string) => void): Promise<ImportResult> {
  const { recs, names, cover } = await readFiles(files, onProgress);
  if (!recs.length) throw new EmptyImport('売上の行が見つかりませんでした');
  onProgress('表を組み立てています…');
  await new Promise((r) => setTimeout(r, 0));
  return prev ? appendWithAudit(prev, recs, names, cover) : { ds: buildDataset(recs, names, cover) };
}
