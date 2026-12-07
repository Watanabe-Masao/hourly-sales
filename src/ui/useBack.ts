// 端末の「戻る」で戻せるものを知らせる
import { useEffect, useRef } from 'react';
import { createBack, type Owner } from '../lib/back';

const back = typeof window !== 'undefined' && window.history ? createBack(window.history) : null;
if (back) window.addEventListener('popstate', (e) => back.onPop(e.state));

/**
 * n 個ぶん「戻る」で戻せるものがある、と知らせる（開いていれば true／1、階層のように重なるものは個数）。
 * 「戻る」が来たら fn を1回ずつ呼ぶ。fn は必ず1つ戻すこと（戻さないと、数が合わなくなる）
 */
export function useBack(n: number | boolean, fn: () => void, prio: number) {
  const count = Number(n);
  const ref = useRef(fn);
  ref.current = fn;
  const own = useRef<Owner | null>(null);
  useEffect(() => {
    const o = back?.add(prio, () => ref.current()) ?? null;
    own.current = o;
    return () => { if (o) back?.remove(o); own.current = null; };
  }, [prio]);
  // 強さが変わると持ち主を作り直すので、数も入れ直す
  useEffect(() => { if (own.current) back?.set(own.current, count); }, [count, prio]);
}
