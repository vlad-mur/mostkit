// МостKit: пересылает готовый PDF в чат с ботом тому, кто нажал кнопку, отвечает на «Старт»
// и ведёт обезличенный счёт: сколько людей, расчётов и PDF. Имена, исходные данные и файлы не хранит.
const SITE = 'https://vlad-mur.github.io', MAX = 10 * 1024 * 1024, enc = new TextEncoder();
const hmac = async (key, text) => new Uint8Array(await crypto.subtle.sign('HMAC',
  await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(text)));

// подпись Telegram: подтверждает, что запрос пришёл из приложения этого бота и от этого человека
async function user(initData, token, age = 86400) {
  const p = new URLSearchParams(initData), hash = p.get('hash') || '';
  p.delete('hash');
  const text = [...p].map(([k, v]) => k + '=' + v).sort().join('\n');
  const good = [...await hmac(await hmac(enc.encode('WebAppData'), token), text)].map(b => b.toString(16).padStart(2, '0')).join('');
  let diff = good.length ^ hash.length;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff || Date.now() / 1000 - Number(p.get('auth_date')) > age) return null;
  return JSON.parse(p.get('user') || 'null')?.id || null;
}

const HELLO = ['Здравствуйте! Это МостKit: подбор крана и башен СВСиУ с листом в PDF.',
  'Нажмите кнопку ниже, чтобы открыть приложение. Готовые листы PDF придут в этот чат.',
  'В следующий раз приложение можно запустить кнопкой «Открыть» слева от строки сообщения.'].join('\n\n');
const ABOUT = 'Подбор крана и сборка башен СВСиУ: МИК-С, МОП ХСИ-20, PERI.\n\nСхема, спецификация и лист А3 в PDF.\n\nНажмите «Старт».';
const hex = a => [...a].map(b => b.toString(16).padStart(2, '0')).join('');
const api = (token, method, body) => fetch('https://api.telegram.org/bot' + token + '/' + method,
  { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// ===== статистика. Строка: день, код человека (необратимый), что сделал, кран или система, сколько раз
const OWNER = 'vlad_muravskii', DAY = (d = 0) => new Date(Date.now() + 3 * 36e5 - d * 864e5).toISOString().slice(0, 10);   // дни по Минску
const NAMES = { mik: 'МИК-С', mop: 'МОП ХСИ-20', mpr: 'PERI MULTIPROP', pup: 'PERI UP' };
async function count(req, env, token) {
  if (req.headers.get('origin') !== SITE) return 403;
  const t = await req.text();
  if (t.length > 8000) return 413;
  const b = JSON.parse(t), x = String(b.x || ''), w = String(b.w || '');
  if (!['o', 'c', 't', 'p'].includes(b.k) || !/^[\wа-яё .,()\/-]{0,40}$/i.test(x)) return 400;
  let who = '';
  if (b.i) { const id = await user(String(b.i), token, 30 * 86400); if (id) who = 't' + hex(await hmac(enc.encode(token), 'stat' + id)).slice(0, 20); }
  else if (/^[0-9a-f-]{36}$/.test(w)) who = 'w' + hex(await hmac(enc.encode(token), 'stat' + w)).slice(0, 20);
  if (!who) return 403;
  await env.DB.prepare('INSERT INTO ev (day, who, k, x, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (day, who, k, x) DO UPDATE SET n = n + 1 WHERE n < 500')
    .bind(DAY(), who, b.k, x).run();
  return 200;
}
async function report(env) {
  const from = [DAY(), DAY(6), '0'], all = (q, ...a) => env.DB.prepare(q).bind(...a).all().then(r => r.results);
  const sum = await Promise.all(from.map(d => all('SELECT k, SUM(n) n FROM ev WHERE day >= ? GROUP BY k', d)));
  const men = await Promise.all(from.map(d => all('SELECT COUNT(DISTINCT who) n, COUNT(DISTINCT CASE WHEN who LIKE \'t%\' THEN who END) t FROM ev WHERE day >= ?', d)));
  const top = await all('SELECT k, x, SUM(n) n FROM ev WHERE k IN (\'c\', \'t\') GROUP BY k, x ORDER BY n DESC LIMIT 40');
  const first = (await all('SELECT MIN(day) d FROM ev'))[0]?.d, g = (i, k) => sum[i].find(r => r.k === k)?.n || 0;
  const line = (n, f) => n.padEnd(13) + [0, 1, 2].map(i => String(f(i)).padStart(7)).join('');
  const best = k => top.filter(r => r.k === k).slice(0, 3).map(r => (NAMES[r.x] || r.x) + ' (' + r.n + ')').join(', ') || 'пока нет';
  const safe = s => s.replace(/[<>&]/g, '');
  return '<b>МостKit, статистика</b>\n<pre>' + safe([' '.repeat(13) + 'сегодня'.padStart(7) + ' 7 дней'.padStart(7) + '  всего'.padStart(7),
    line('Пользователи', i => men[i][0].n), line('  в Telegram', i => men[i][0].t), line('Открытия', i => g(i, 'o')),
    line('Расчёты', i => g(i, 'c') + g(i, 't')), line('  краны', i => g(i, 'c')), line('  башни', i => g(i, 't')), line('PDF', i => g(i, 'p'))].join('\n'))
    + '</pre>\nКраны: ' + safe(best('c')) + '\nБашни: ' + safe(best('t')) + (first ? '\n\nСчёт ведётся с ' + first.split('-').reverse().join('.') : '');
}

export default {
  async fetch(req, env) {
    const token = (env.BOT_TOKEN || '').trim();
    const say = (code, error) => new Response(JSON.stringify({ ok: code === 200, error }), { status: code,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': SITE, 'vary': 'origin' } });
    if (req.method === 'OPTIONS') return say(200);
    const url = new URL(req.url);
    if (token && url.pathname === '/hook' && req.method === 'POST') {   // сообщения боту
      if (req.headers.get('x-telegram-bot-api-secret-token') !== hex(await hmac(enc.encode(token), 'hook'))) return say(403, 'auth');
      try {
        const m = (await req.json()).message;
        // «статистика», «стат», /stat – в том числе набранные не в той раскладке
        if (/^[\/.]?(статистика|стат|stat|statistika|ыефе|cnfn|cnfnbcnbrf)(@\w+)?[.!?]?$/i.test((m?.text || '').trim()) && m.chat?.type === 'private') {
          const me = String(m.from?.username || '');
          await api(token, 'sendMessage', { chat_id: m.chat.id, parse_mode: 'HTML', text: me.toLowerCase() === OWNER
            ? await report(env).catch(() => 'Статистика сейчас недоступна, попробуйте позже.')
            : 'Статистика доступна только разработчику приложения.' + (me ? ' Вы вошли как @' + me + '.' : ' У вашего аккаунта не задано имя пользователя.') });
        } else if (m?.text && m.chat?.type === 'private') await api(token, 'sendMessage', { chat_id: m.chat.id, text: HELLO,
          reply_markup: { inline_keyboard: [[{ text: 'Открыть МостKit', web_app: { url: SITE + '/mostkit/' } }]] } });
      } catch {}
      return say(200);
    }
    if (token && url.pathname === '/setup' && req.method === 'GET') {   // включить ответы бота (адрес всегда один и тот же)
      const r = await api(token, 'setWebhook', { url: url.origin + '/hook', secret_token: hex(await hmac(enc.encode(token), 'hook')), allowed_updates: ['message'] });
      const d = await api(token, 'setMyDescription', { description: ABOUT });   // текст до нажатия «Старт»
      return say(r.ok && d.ok ? 200 : 502, r.ok && d.ok ? 'hook and text on' : 'telegram ' + r.status + ' ' + d.status);
    }
    if (token && url.pathname === '/stat' && req.method === 'POST') return say(await count(req, env, token).catch(() => 500));
    if (req.method === 'GET') return say(200, token ? 'ready' : 'no token');
    if (req.method !== 'POST' || !token) return say(400, 'bad request');
    if (Number(req.headers.get('content-length') || 0) > MAX) return say(413, 'too big');
    try {
      const f = await req.formData(), file = f.get('file'), id = await user(String(f.get('initData') || ''), token);
      if (!id) return say(403, 'auth');
      if (!file || typeof file === 'string' || file.size > MAX || await file.slice(0, 5).text() !== '%PDF-') return say(400, 'not pdf');
      const out = new FormData();
      out.set('chat_id', String(id));
      out.set('document', file, String(file.name || 'МостKit.pdf').slice(0, 100));
      const r = await fetch('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'POST', body: out });
      return r.ok ? say(200) : say(r.status === 403 ? 409 : 502, 'telegram ' + r.status);
    } catch { return say(500, 'error'); }
  }
};
