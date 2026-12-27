const PHONE = '0997482415';
const ORIGIN = 'https://zo2mqoe.github.io';

export default {
  async fetch(request, env, ctx) {
    const cors = {
      'Access-Control-Allow-Origin': ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
    const fail = (message, status) => reply({ status: 'error', message }, status);

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' || request.headers.get('Origin') !== ORIGIN) return fail('ไม่อนุญาต', 403);

    let code;
    try {
      const url = new URL(String((await request.json()).link).trim());
      if (url.hostname === 'gift.truemoney.com') code = url.searchParams.get('v');
    } catch {}
    if (!code || !/^[0-9A-Za-z]{10,64}$/.test(code)) return fail('ลิงก์ซองไม่ถูกต้อง', 400);

    const unknown = 'ยืนยันผลรับซองไม่ได้ ห้ามส่งซองใหม่ กรุณาติดต่อร้านทาง LINE';
    let data;
    try {
      const res = await fetch(`https://gift.truemoney.com/campaign/vouchers/${code}/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ mobile: PHONE, voucher_hash: code }),
      });
      data = await res.json();
    } catch (e) {
      console.log('redeem failed', String(e));
      return fail(unknown, 502);
    }

    const result = data?.status?.code;
    if (result !== 'SUCCESS') {
      console.log('redeem result', result);
      const messages = {
        VOUCHER_OUT_OF_STOCK: 'ซองนี้ถูกรับไปแล้ว',
        VOUCHER_EXPIRED: 'ซองนี้หมดอายุแล้ว',
        VOUCHER_NOT_FOUND: 'ไม่พบซองนี้',
        CANNOT_GET_OWN_VOUCHER: 'ใช้ซองของเบอร์ร้านเองไม่ได้',
      };
      return fail(messages[result] || unknown, 400);
    }

    const baht = data.data?.my_ticket?.amount_baht ?? data.data?.voucher?.redeemed_amount_baht;
    const amount = baht == null ? null : Number(String(baht).replace(/,/g, ''));

    // แจ้งยอดที่รับจริงจาก Worker เข้า Discord (ตั้ง secret ชื่อ WEBHOOK_URL)
    if (env.WEBHOOK_URL) {
      ctx.waitUntil(fetch(env.WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `💰 รับซองสำเร็จ ${amount ?? '(เช็กยอดในแอป)'} บาท\nรหัสซอง: ${code}`, allowed_mentions: { parse: [] } }),
      }).catch(() => {}));
    }
    return reply({ status: 'success', amount });
  },
};
