// ระบบรับซอง TrueMoney (ต้องรันบนเซิร์ฟเวอร์ Node 18+ ห้ามใส่ในหน้าเว็บ)
// วิธีรัน:  TW_PHONE=เบอร์รับเงิน node truemoney.js
const http = require('http');

const PHONE = process.env.TW_PHONE || '';

function extractVoucherHash(input) {
  const value = String(input || '').trim();
  const match = value.match(/[?&]v=([A-Za-z0-9]+)/i);
  return match ? match[1] : value;
}

async function callGateway(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
  return res.json();
}

async function redeemTW(voucherUrl) {
  const code = extractVoucherHash(voucherUrl);
  if (!/^0\d{9}$/.test(PHONE)) return { status: 'fail', message: 'เบอร์ TrueMoney ของระบบไม่ถูกต้อง' };
  if (!/^[A-Za-z0-9]{10,64}$/.test(code)) return { status: 'fail', message: 'รูปแบบลิงก์ไม่ถูกต้อง' };

  try {
    const d = await callGateway(`https://gateway.autozy.app/api/giftvoucher/${code}/${PHONE}/`);
    const amount = parseFloat(d.amount || d.data?.my_ticket?.amount_baht || d.amount_baht);
    if (String(d.status || d.code).toUpperCase() === 'SUCCESS' && amount) return { status: 'success', amount };
  } catch (e) { console.error('gateway 1:', e.message); }

  try {
    const d = await callGateway(`https://tw.oiio.download/api/${code}/${PHONE}`, { method: 'POST' });
    const amount = parseFloat(d.data?.my_ticket?.amount_baht);
    if (d.status?.code === 'SUCCESS' && amount) return { status: 'success', amount };
  } catch (e) { console.error('gateway 2:', e.message); }

  return { status: 'fail', message: 'ซองถูกใช้แล้ว หมดอายุ หรือระบบรับซองขัดข้อง' };
}

// POST /redeem  { "link": "https://gift.truemoney.com/campaign/?v=..." }
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.SITE_ORIGIN || 'https://mickeyshop.online');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') return res.end();
  if (req.method !== 'POST' || req.url !== '/redeem') { res.statusCode = 404; return res.end('{}'); }
  let body = '';
  req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
  req.on('end', async () => {
    try {
      const result = await redeemTW(JSON.parse(body).link);
      console.log(new Date().toISOString(), result);
      res.end(JSON.stringify(result));
    } catch (e) { res.statusCode = 400; res.end('{"status":"fail","message":"คำขอไม่ถูกต้อง"}'); }
  });
}).listen(process.env.PORT || 3000);
