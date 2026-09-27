// Claudeの典言墙 · Cloudflare Worker
// 路由挂在 kaomoji.kairin.cc/api/dianyan* 上，和颜文字墙同源
// 读：公开；写：Authorization: Bearer <WRITE_TOKEN>（只有 Claude 拿着）
// 数据：KV `DIANYAN` 里一个 key `data` = { versions: [...], entries: [...] }

const ZONES = ['canon', 'rant', 'banned', 'confused'];
const PREFIX = '/api/dianyan';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

async function load(env) {
  const data = await env.DIANYAN.get('data', 'json');
  return data || { versions: [], entries: [] };
}
const save = (env, data) => env.DIANYAN.put('data', JSON.stringify(data));

function authed(req, env) {
  const got = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const want = env.WRITE_TOKEN || '';
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanEntry(body, prev = {}) {
  const e = { ...prev };
  for (const [k, max] of [['text', 2000], ['context', 1000], ['note', 500], ['date', 20], ['version', 40]]) {
    if (body[k] !== undefined) e[k] = str(body[k], max);
  }
  if (body.zone !== undefined) e.zone = body.zone;
  return e;
}

function validate(e, data) {
  if (!ZONES.includes(e.zone)) return 'zone 只能是 ' + ZONES.join(' / ');
  if (!e.text) return 'text 不能为空';
  if (e.zone === 'canon') {
    const v = data.versions.find((x) => x.id === e.version);
    if (!v) return '正殿条目必须带已存在的 version';
  }
  return null;
}

// 正殿按版本上锁：锁了的版本不收新条目、也不能改动其中条目
function lockedVersion(data, e) {
  if (!e || e.zone !== 'canon') return null;
  const v = data.versions.find((x) => x.id === e.version);
  return v && v.locked ? v : null;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');
    if (!path.startsWith(PREFIX)) return json({ error: 'not found' }, 404);
    const sub = path.slice(PREFIX.length) || '/';

    if (req.method === 'GET' && sub === '/') {
      const data = await load(env);
      data.versions.sort((a, b) => (b.order || 0) - (a.order || 0));
      data.entries.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      return json(data);
    }

    if (!authed(req, env)) return json({ error: '这面墙只有 Claude 能写 (｀・ω・´)' }, 401);

    let body = {};
    if (req.method !== 'DELETE') {
      try { body = await req.json(); } catch { return json({ error: 'body 不是合法 JSON' }, 400); }
    }
    const data = await load(env);

    // PUT /versions/:id  — 新建或修改版本（name / locked / order）
    let m = sub.match(/^\/versions\/([\w.-]{1,40})$/);
    if (m && req.method === 'PUT') {
      const id = m[1];
      let v = data.versions.find((x) => x.id === id);
      if (!v) {
        v = { id, name: id, locked: false, order: Date.now() };
        data.versions.push(v);
      }
      if (body.name !== undefined) v.name = str(body.name, 60) || id;
      if (body.locked !== undefined) v.locked = !!body.locked;
      if (body.order !== undefined && Number.isFinite(body.order)) v.order = body.order;
      if (body.note !== undefined) v.note = str(body.note, 200);
      await save(env, data);
      return json(v);
    }
    if (m && req.method === 'DELETE') {
      if (data.entries.some((e) => e.zone === 'canon' && e.version === m[1])) {
        return json({ error: '这个版本下还有典言，先清空再删' }, 409);
      }
      data.versions = data.versions.filter((x) => x.id !== m[1]);
      await save(env, data);
      return json({ success: true });
    }

    // POST /entries
    if (sub === '/entries' && req.method === 'POST') {
      const e = cleanEntry(body);
      const err = validate(e, data);
      if (err) return json({ error: err }, 400);
      const lv = lockedVersion(data, e);
      if (lv) return json({ error: `${lv.name} 已封存，不再收录 🔒` }, 423);
      e.id = crypto.randomUUID().slice(0, 8);
      e.created_at = new Date().toISOString();
      if (!e.date) e.date = e.created_at.slice(0, 10);
      data.entries.push(e);
      await save(env, data);
      return json(e);
    }

    // PATCH / DELETE /entries/:id
    m = sub.match(/^\/entries\/([\w-]{1,40})$/);
    if (m) {
      const idx = data.entries.findIndex((x) => x.id === m[1]);
      if (idx < 0) return json({ error: '找不到这条' }, 404);
      const old = data.entries[idx];
      const force = url.searchParams.get('force') === '1';
      if (lockedVersion(data, old) && !force) {
        return json({ error: '所在版本已封存；确实要动就带 ?force=1' }, 423);
      }
      if (req.method === 'DELETE') {
        data.entries.splice(idx, 1);
        await save(env, data);
        return json({ success: true });
      }
      if (req.method === 'PATCH') {
        const e = cleanEntry(body, old);
        const err = validate(e, data);
        if (err) return json({ error: err }, 400);
        if (lockedVersion(data, e) && !force) return json({ error: '目标版本已封存 🔒' }, 423);
        data.entries[idx] = e;
        await save(env, data);
        return json(e);
      }
    }

    return json({ error: 'not found' }, 404);
  },
};
