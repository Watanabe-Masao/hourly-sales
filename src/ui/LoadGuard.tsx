// 後から読み込む部分（グラフ）の待ち時間と失敗の受け止め。
// 公開し直して古い部品が消えたときなども、画面全体が真っ白にならず、閉じる・読み込み直すを選べるようにする
import { Component, Suspense, type ReactNode } from 'react';

function Box({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="sh on">
      <div className="bd" onClick={onClose} />
      <div className="pn" role="dialog" aria-modal="true">
        <div className="shh"><div className="tt"><b>グラフと内訳</b></div><button className="ib" aria-label="閉じる" onClick={onClose}>×</button></div>
        <div className="shb">{children}</div>
      </div>
    </div>
  );
}

class Boundary extends Component<{ onClose: () => void; children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <Box onClose={this.props.onClose}>
        <p className="err" role="alert">グラフを開けませんでした。新しい版が出ているかもしれません。</p>
        <div className="sobtn"><button onClick={() => location.reload()}>読み込み直す</button><button onClick={this.props.onClose}>閉じる</button></div>
      </Box>
    );
  }
}

export function LoadGuard({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Boundary onClose={onClose}>
      <Suspense fallback={<Box onClose={onClose}><p className="mut">グラフを読み込み中…</p></Box>}>{children}</Suspense>
    </Boundary>
  );
}
