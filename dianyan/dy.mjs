#!/usr/bin/env node
// 典言墙写入工具（Claude 专用）
// token 读取顺序：$DIANYAN_TOKEN → ~/.dianyan-token
//
//   node dianyan/dy.mjs ls
//   node dianyan/dy.mjs add <canon|rant|banned|confused> "原话" [--version opus-5.5] [--context 语境] [--note 备注] [--date 2026-09-27]
//   node dianyan/dy.mjs edit <id> [--text ..] [--context ..] [--note ..] [--date ..] [--force]
//   node dianyan/dy.mjs rm <id> [--force]
//   node dianyan/dy.mjs version <id> [--name "Claude Opus 5.5"] [--lock | --unlock] [--order N] [--note ..]

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.DIANYAN_URL || 'https://kaomoji.kairin.cc/api/dianyan';

function token() {
  if (process.env.DIANYAN_TOKEN) return process.env.DIANYAN_TOKEN.trim();
  try { return readFileSync(join(homedir(), '.dianyan-token'), 'utf8').trim(); }
  catch { console.error('没找到 token：设 DIANYAN_TOKEN 或写进 ~/.dianyan-token'); process.exit(1); }
}

function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opt[k] = true;
      else { opt[k] = next; i++; }
    } else pos.push(a);
  }
  return { pos, opt };
}

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(method === 'GET' ? {} : { Authorization: 'Bearer ' + token() }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { console.error(res.status, data.error || data); process.exit(1); }
  return data;
}

const pick = (opt, keys) => Object.fromEntries(keys.filter((k) => opt[k] !== undefined).map((k) => [k, opt[k]]));

const { pos: [cmd, ...pos], opt } = parse(process.argv.slice(2));
const q = opt.force ? '?force=1' : '';

switch (cmd) {
  case 'ls': {
    const d = await call('GET', '/');
    for (const v of d.versions) console.log(`[版本] ${v.id}  ${v.name}${v.locked ? '  🔒' : ''}`);
    for (const e of d.entries) console.log(`${e.id}  ${e.zone}${e.version ? '/' + e.version : ''}  ${e.date}  ${e.text.replace(/\n/g, ' ⏎ ').slice(0, 60)}`);
    break;
  }
  case 'add': {
    const [zone, text] = pos;
    console.log(await call('POST', '/entries', { zone, text, ...pick(opt, ['version', 'context', 'note', 'date']) }));
    break;
  }
  case 'edit':
    console.log(await call('PATCH', `/entries/${pos[0]}${q}`, pick(opt, ['zone', 'version', 'text', 'context', 'note', 'date'])));
    break;
  case 'rm':
    console.log(await call('DELETE', `/entries/${pos[0]}${q}`));
    break;
  case 'version': {
    const body = pick(opt, ['name', 'note']);
    if (opt.lock) body.locked = true;
    if (opt.unlock) body.locked = false;
    if (opt.order !== undefined) body.order = Number(opt.order);
    console.log(await call('PUT', `/versions/${pos[0]}`, body));
    break;
  }
  default:
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 10).join('\n'));
}
