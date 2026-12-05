# hourly-sales

店別×時間帯の売上を、表とグラフでドリルダウンするスマホ向けツールです。

- 公開先：https://watanabe-masao.github.io/hourly-sales/
- 使い方：最初の画面で時間帯別売上の CSV（cp932）か、CSV をまとめた ZIP を選びます。店ごとのフォルダに分かれていれば、フォルダ名を店コードとして読み取ります。
- スマホでは「ホーム画面に追加」でアプリのように使えます。一度開いたあとは、電波がなくても開けます（データも端末の中にあるため）。
- データの扱い：読み込んだデータは**この端末の中（IndexedDB）だけ**に保存し、ブラウザの中のデータベース（DuckDB-WASM）で集計します。サーバーへは送りません。売上データはリポジトリに入れないでください（`.gitignore` で CSV・ZIP を除外しています）。

## 開発

```sh
npm ci
npm run dev     # 開発サーバー
npm test        # テスト（実データは使わず、架空の CSV で確かめる）
npm run build   # 本番用ビルド（dist/）
```

- 構成：React + TypeScript + Vite、グラフは ECharts、状態は zustand、集計は DuckDB-WASM
- PR を出すと CI（テストとビルド）が動きます。main に入ると GitHub Pages に自動で公開されます。
