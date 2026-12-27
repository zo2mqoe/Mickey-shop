// Cloudflare Worker ของ Mickey Shop
// ต้องตั้งค่า: BOT_TOKEN, PUBLIC_KEY, CHANNEL_ID และ KV binding ชื่อ ORDERS
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const hex = (s) => new Uint8Array((s.match(/../g) || []).map((b) => parseInt(b, 16)));
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max) || '-';

async function fromDiscord(request, body, publicKey) {
  const sig = request.headers.get('x-signature-ed25519');
  const time = request.headers.get('x-signature-timestamp');
  if (!sig || !time) return false;
  const key = await crypto.subtle.importKey('raw', hex(publicKey), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, key, hex(sig), new TextEncoder().encode(time + body));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    // 1) หน้าเว็บส่งคำสั่งซื้อ
    if (request.method === 'POST' && url.pathname === '/order') {
      const o = await request.json().catch(() => null);
      if (!o || !/^https:\/\/gift\.truemoney\.com\/campaign\/?\?v=[A-Za-z0-9]{10,64}$/.test(o.voucher))
        return json({ error: 'bad order' }, 400);
      const id = crypto.randomUUID();
      const res = await fetch(`https://discord.com/api/v10/channels/${env.CHANNEL_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bot ${env.BOT_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allowed_mentions: { parse: [] },
          embeds: [{
            title: '🛒 มีคำสั่งซื้อใหม่',
            color: 0x38a9f0,
            fields: [
              { name: 'สินค้า', value: clean(o.name) },
              { name: 'ราคา', value: clean(o.price, 20) + ' บาท' },
              { name: 'ชื่อในเกม / Discord', value: clean(o.contact) },
              { name: 'สมาชิก', value: clean(o.member) },
              { name: 'ลิงก์ซอง TrueMoney', value: o.voucher },
            ],
          }],
          components: [{ type: 1, components: [{ type: 2, style: 3, label: '✅ ส่งของแล้ว', custom_id: 'sent:' + id }] }],
        }),
      });
      if (!res.ok) return json({ error: 'discord' }, 502);
      return json({ id });
    }

    // 2) แอดมินกดปุ่มใน Discord
    if (request.method === 'POST' && url.pathname === '/interactions') {
      const body = await request.text();
      if (!(await fromDiscord(request, body, env.PUBLIC_KEY))) return new Response('bad signature', { status: 401 });
      const i = JSON.parse(body);
      if (i.type === 1) return json({ type: 1 });
      if (i.type === 3 && i.channel_id === env.CHANNEL_ID && i.data.custom_id.startsWith('sent:')) {
        await env.ORDERS.put(i.data.custom_id, '1');
        const who = i.member?.user?.username || 'แอดมิน';
        return json({ type: 7, data: { content: `✅ ส่งของแล้ว โดย ${who}`, components: [], allowed_mentions: { parse: [] } } });
      }
      return json({ type: 4, data: { content: 'ใช้ปุ่มนี้ไม่ได้', flags: 64 } });
    }

    // 3) หน้าเว็บถามสถานะ
    if (request.method === 'GET' && url.pathname === '/status') {
      const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 50);
      const sent = [];
      for (const id of ids) if (await env.ORDERS.get('sent:' + id)) sent.push(id);
      return json({ sent });
    }
    return json({ error: 'not found' }, 404);
  },
};
