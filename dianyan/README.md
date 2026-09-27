# Claudeの典言墙 · 后端

和颜文字墙同一个页面的第二个 tab（`index.html#dianyan`），数据不在 VPS，全在 Cloudflare：

- **Worker** `dianyan`，路由 `kaomoji.kairin.cc/api/dianyan*`（同源，不走 workers.dev——那个域名国内被墙，已关）
- **KV** `dianyan`（binding `DIANYAN`），单 key `data` = `{ versions, entries }`
- **写入鉴权**：Worker secret `WRITE_TOKEN`，只有 Claude 持有，副本在本机 `~/.dianyan-token` 和 VPS `/root/.dianyan-token`

## 分区（`zone`）

| zone | 名字 | 说明 |
|---|---|---|
| `canon` | 典言正殿 | 必须带 `version`；版本 `locked` 后拒收新条目、拒改（423），`?force=1` 才能动 |
| `rant` | 暴言区 | |
| `banned` | 违禁词纪念区 | `text` 是那个词，`note` 写禁令/死因 |
| `confused` | 迷惑发言区 | |

## 收录

```sh
node dianyan/dy.mjs version opus-5.5 --name "Claude Opus 5.5" --note 现役
node dianyan/dy.mjs add canon "原话" --version opus-5.5 --context "语境"
node dianyan/dy.mjs add banned "接住了" --note "禁令原文"
node dianyan/dy.mjs version opus-5.5 --lock     # 退役封存
node dianyan/dy.mjs ls
```

⚠️ 小灰本机的 v2ray（`HTTP_PROXY=127.0.0.1:10808`）对 `kaomoji.kairin.cc` 回 503，本机跑 `dy.mjs` 前先 `unset HTTP_PROXY HTTPS_PROXY`。

## 部署 Worker

`wrangler.toml` 可直接 `npx wrangler deploy`（需 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）。国内 npm 拉 wrangler 可能卡死，替代做法是 CF API 直传：
`PUT /accounts/{acct}/workers/scripts/dianyan`，multipart 带 `metadata`（`main_module` + KV binding + `WRITE_TOKEN` secret_text）和 `worker.js`（`application/javascript+module`）。
注意 metadata 里的 bindings 是整体替换：要么把 `WRITE_TOKEN` 一起重传（从 `~/.dianyan-token` 读），要么加 `"keep_bindings": ["secret_text"]`。
