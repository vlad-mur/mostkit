// МостKit: пересылает готовый PDF в чат с ботом тому, кто нажал кнопку, и отвечает на «Старт». Ничего не хранит.
const SITE = 'https://vlad-mur.github.io', MAX = 10 * 1024 * 1024, enc = new TextEncoder();
const hmac = async (key, text) => new Uint8Array(await crypto.subtle.sign('HMAC',
  await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(text)));

// подпись Telegram: подтверждает, что запрос пришёл из приложения этого бота и от этого человека
async function user(initData, token) {
  const p = new URLSearchParams(initData), hash = p.get('hash') || '';
  p.delete('hash');
  const text = [...p].map(([k, v]) => k + '=' + v).sort().join('\n');
  const good = [...await hmac(await hmac(enc.encode('WebAppData'), token), text)].map(b => b.toString(16).padStart(2, '0')).join('');
  let diff = good.length ^ hash.length;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff || Date.now() / 1000 - Number(p.get('auth_date')) > 86400) return null;
  return JSON.parse(p.get('user') || 'null')?.id || null;
}

const HELLO = ['Здравствуйте! Это МостKit: подбор крана и башен СВСиУ с листом в PDF.',
  'Нажмите кнопку ниже, чтобы открыть приложение. Готовые листы PDF придут в этот чат.',
  'В следующий раз приложение можно запустить кнопкой «Открыть» слева от строки сообщения.'].join('\n\n');
const ABOUT = 'Подбор крана и сборка башен СВСиУ: МИК-С, МОП ХСИ-20, PERI.\n\nСхема, спецификация и лист А3 в PDF.\n\nНажмите «Старт».';
const hex = a => [...a].map(b => b.toString(16).padStart(2, '0')).join('');
const api = (token, method, body) => fetch('https://api.telegram.org/bot' + token + '/' + method,
  { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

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
        if (m?.text && m.chat?.type === 'private') await api(token, 'sendMessage', { chat_id: m.chat.id, text: HELLO,
          reply_markup: { inline_keyboard: [[{ text: 'Открыть МостKit', web_app: { url: SITE + '/mostkit/' } }]] } });
      } catch {}
      return say(200);
    }
    if (token && url.pathname === '/setup' && req.method === 'GET') {   // включить ответы бота (адрес всегда один и тот же)
      const r = await api(token, 'setWebhook', { url: url.origin + '/hook', secret_token: hex(await hmac(enc.encode(token), 'hook')), allowed_updates: ['message'] });
      const d = await api(token, 'setMyDescription', { description: ABOUT });   // текст до нажатия «Старт»
      return say(r.ok && d.ok ? 200 : 502, r.ok && d.ok ? 'hook and text on' : 'telegram ' + r.status + ' ' + d.status);
    }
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
