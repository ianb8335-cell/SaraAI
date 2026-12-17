// Pornire: GEMINI_API_KEY=... node server.js   (Node 18+)
const http = require('http'), fs = require('fs'), path = require('path');
const KEY = process.env.GEMINI_API_KEY, MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

// Limite pentru uz public (se resetează și la repornire)
const DAY_MAX = +process.env.DAY_MAX || 300, IP_MAX = +process.env.IP_MAX || 20;
let day = '', total = 0, ips = new Map();
function allowed(req) {
  const today = new Date().toISOString().slice(0,10);
  if (today !== day) { day = today; total = 0; ips = new Map(); }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
  const n = ips.get(ip) || 0;
  if (total >= DAY_MAX || n >= IP_MAX) return false;
  ips.set(ip, n + 1); total++; return true;
}

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    return fs.createReadStream(path.join(__dirname,'index.html')).pipe(res);
  }
  if (req.method !== 'POST' || req.url !== '/chat') { res.writeHead(404); return res.end(); }
  // doar JSON: blochează cererile trimise de alte site-uri
  if (!String(req.headers['content-type']).startsWith('application/json')) { res.writeHead(415); return res.end(); }
  const fail = (code, msg) => { res.writeHead(code, {'Content-Type':'text/plain; charset=utf-8'}); res.end(msg); };
  if (!KEY) return fail(500, 'Lipsește GEMINI_API_KEY. Setează cheia și repornește serverul.');
  if (!allowed(req)) return fail(429, 'S-a atins limita de mesaje pentru azi. Revino mâine.');
  try {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 25e6) return fail(413, 'Fotografia este prea mare.'); chunks.push(c); }
    const { messages } = JSON.parse(Buffer.concat(chunks));
    const stop = new AbortController(); res.on('close', () => stop.abort());
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST', signal: stop.signal,
      headers: {'Content-Type':'application/json', Authorization:`Bearer ${KEY}`},
      body: JSON.stringify({ model: MODEL, stream: true, max_tokens: 4000, messages: [
        { role: 'system', content: 'Ești Sara AI, un asistent prietenos. Răspunzi în limba utilizatorului.' },
        ...messages.filter(m => m.role === 'user' || m.role === 'assistant').slice(-12)
      ] })
    });
    if (!r.ok) return fail(r.status, `Gemini a răspuns cu eroarea ${r.status}: ${await r.text()}`);
    res.writeHead(200, {'Content-Type':'text/event-stream'});
    for await (const c of r.body) res.write(c);
    res.end();
  } catch (e) {
    if (res.headersSent) res.end(); else fail(500, 'Conexiunea a eșuat: ' + e.message);
  }
}).listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Sara AI a pornit'));
