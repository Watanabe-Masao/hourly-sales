// 「戻る」をそろえる仕組み：開いているものの数と履歴の深さが合うこと、手前のものから戻ること
import { describe, expect, it } from 'vitest';
import { createBack } from '../lib/back';

/** ブラウザの履歴のまね。go は後から知らせが来る（本物と同じく、すぐには動かない） */
function fake() {
  const entries: unknown[] = [null];
  let i = 0;
  const jobs: (() => void)[] = [];
  let pop: (s: unknown) => void = () => undefined;
  const h = {
    get state() { return entries[i]; },
    pushState(s: unknown) { entries.splice(i + 1); entries.push(s); i++; },
    go(n: number) { jobs.push(() => { i = Math.max(0, Math.min(entries.length - 1, i + n)); pop(entries[i]); }); },
  };
  const later = (f: () => void) => { jobs.push(f); };
  const run = () => { for (let n = 0; jobs.length && n < 100; n++) jobs.shift()!(); };
  return { h, later, run, depth: () => i, onPop: (f: (s: unknown) => void) => { pop = f; }, userBack: () => { h.go(-1); run(); }, userForward: () => { h.go(1); run(); } };
}
function setup() {
  const f = fake();
  const b = createBack(f.h, f.later);
  f.onPop(b.onPop);
  return { f, b };
}

describe('戻るをそろえる', () => {
  it('開くと履歴に1段、端末の戻るで閉じる', () => {
    const { f, b } = setup();
    let open = true;
    const o = b.add(60, () => { open = false; });
    b.set(o, 1); f.run();
    expect(f.depth()).toBe(1);
    f.userBack();
    expect(open).toBe(false);
    expect(f.depth()).toBe(0);
  });

  it('画面のボタンで閉じたら、履歴も1段戻す（次の戻るで余分に戻らない）', () => {
    const { f, b } = setup();
    let lv = 2, sheet = 0;
    const t = b.add(10, () => { lv--; });
    const s = b.add(72, () => { sheet++; });
    b.set(t, 2); b.set(s, 1); f.run();
    expect(f.depth()).toBe(3);
    b.set(s, 0); f.run(); // × で閉じた
    expect(f.depth()).toBe(2);
    expect(sheet).toBe(0);
    f.userBack();
    expect(lv).toBe(1); // 階層が1つ上がるだけ
  });

  it('手前のものから戻す：選択 → 画面 → 階層', () => {
    const { f, b } = setup();
    const log: string[] = [];
    const t = b.add(10, () => { log.push('階層'); });
    const p = b.add(30, () => { log.push('画面'); });
    const s = b.add(72, () => { log.push('選択'); });
    b.set(t, 1); b.set(p, 1); b.set(s, 1); f.run();
    f.userBack(); f.userBack(); f.userBack();
    expect(log).toEqual(['選択', '画面', '階層']);
    expect(f.depth()).toBe(0);
  });

  it('閉じてすぐ別のものを開いても、履歴は動かない（探す → プレビュー）', () => {
    const { f, b } = setup();
    let peek = true;
    const s = b.add(80, () => undefined);
    const k = b.add(85, () => { peek = false; });
    b.set(s, 1); f.run();
    b.set(s, 0); b.set(k, 1); f.run();
    expect(f.depth()).toBe(1);
    f.userBack();
    expect(peek).toBe(false);
  });

  it('まとめて閉じたら、その数だけ戻す', () => {
    const { f, b } = setup();
    const a = b.add(60, () => undefined), c = b.add(72, () => undefined);
    b.set(a, 1); b.set(c, 1); f.run();
    b.set(a, 0); b.set(c, 0); f.run();
    expect(f.depth()).toBe(0);
  });

  it('自分で戻している途中に開いたものも、あとで積む', () => {
    const { f, b } = setup();
    const a = b.add(60, () => undefined), c = b.add(30, () => undefined);
    b.set(a, 1); f.run();
    b.set(a, 0);
    f.later(() => b.set(c, 1)); // 戻す指示のあと、知らせが来る前に開く
    f.run();
    expect(f.depth()).toBe(1);
  });

  it('「進む」で、もう無い段に来たら、合う深さまで戻す（何も勝手に閉じない）', () => {
    const { f, b } = setup();
    let closed = 0;
    const a = b.add(60, () => { closed++; });
    b.set(a, 1); f.run();
    f.userBack();
    expect(closed).toBe(1);
    f.userForward();
    expect(f.depth()).toBe(0);
    expect(closed).toBe(1);
  });

  it('開き直して前の段が残っていたら、戻して合わせる', () => {
    const f = fake();
    f.h.pushState({ hsb: 1 }); f.h.pushState({ hsb: 2 });
    const b = createBack(f.h, f.later);
    f.onPop(b.onPop);
    f.run();
    expect(f.depth()).toBe(0);
  });

  it('外したもの（画面を離れた）の分も戻す', () => {
    const { f, b } = setup();
    const a = b.add(31, () => undefined);
    b.set(a, 2); f.run();
    b.remove(a); f.run();
    expect(f.depth()).toBe(0);
  });
});
