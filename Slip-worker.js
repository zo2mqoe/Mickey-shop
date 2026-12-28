// Worker ตรวจสลิปของ Mickey Shop (ใช้ SlipOK)
// ตั้งค่าใน Cloudflare → Settings → Variables and Secrets (ชนิด Secret)
//   SLIPOK_BRANCH_ID  = รหัสสาขาจาก SlipOK
//   SLIPOK_API_KEY    = API key จาก SlipOK
//   DISCORD_WEBHOOK   = ลิงก์ webhook (ไม่บังคับ)

const ALLOWED_ORIGIN = 'https://mickeyshop.online';

const MESSAGES = {
  1005: 'ไฟล์ต้องเป็นรูป JPG, PNG หรือ WEBP',
  1006: 'รูปเสียหาย กรุณาเลือกรูปใหม่',
  1007: 'ไม่พบ QR ในรูป ใช้สลิปเต็มใบที่เห็น QR ชัด',
  1008: 'QR ในรูปไม่ใช่สลิปโอนเงิน',
  1009: 'ธนาคารขัดข้องชั่วคราว รอ 15 นาทีแล้วกดตรวจใหม่ ไม่ต้องโอนซ้ำ',
  1010: 'ธนาคารยังส่งข้อมูลไม่ถึง รอสักครู่แล้วกดตรวจใหม่ ไม่ต้องโอนซ้ำ',
  1011: 'ไม่พบรายการโอนนี้ หรือ QR หมดอายุ',
  1012: 'สลิปนี้ถูกใช้เติมไปแล้ว',
  1014: 'สลิปนี้ไม่ได้โอนเข้าบัญชีของร้าน',
};

export default {
  async fetch(request, env, ctx) {
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const reply = (body) => Response.json(body, { headers: cors });
    const fail = (message) => reply({ status: 'error', message });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return fail('ระบบตรวจสลิปพร้อมใช้งาน (ต้องส่งแบบ POST)');
    if (request.headers.get('Origin') !== ALLOWED_ORIGIN) return fail('ไม่อนุญาต');

    try {
      if (!env.SLIPOK_BRANCH_ID || !env.SLIPOK_API_KEY) return fail('ร้านยังตั้งค่าระบบตรวจสลิปไม่ครบ');

      const input = await request.formData();
      const slip = input.get('slip');
      if (!slip || typeof slip === 'string') return fail('ไม่พบรูปสลิป');
      if (slip.size > 5 * 1024 * 1024) return fail('รูปใหญ่เกิน 5 MB');

      const form = new FormData();
      form.append('files', slip, slip.name || 'slip.jpg');
      form.append('log', 'true'); // ให้ SlipOK เช็กสลิปซ้ำและบัญชีผู้รับ

      const res = await fetch('https://api.slipok.com/api/line/apikey/' + env.SLIPOK_BRANCH_ID, {
        method: 'POST',
        headers: { 'x-authorization': env.SLIPOK_API_KEY },
        body: form,
      });
      const json = await res.json();
      const data = json.data;

      // เติมเฉพาะเมื่อผ่านครบทุกข้อเท่านั้น
      if (!res.ok || !json.success || !data || !data.success) {
        console.log('SlipOK', res.status, json.code, json.message);
        return fail(MESSAGES[json.code] || 'ตรวจสลิปไม่ผ่าน กรุณาติดต่อร้าน (รหัส ' + (json.code || res.status) + ')');
      }
      const amount = Number(data.amount);
      if (!(amount > 0)) return fail('อ่านยอดเงินจากสลิปไม่ได้');

      const sender = data.sender || {};
      const result = {
        status: 'success',
        amount,
        ref: data.transRef,
        senderName: sender.displayName || sender.name || '-',
        senderAccount: (sender.account && sender.account.value) || '-',
      };

      if (env.DISCORD_WEBHOOK) {
        ctx.waitUntil(fetch(env.DISCORD_WEBHOOK, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: '✅ เติมอัตโนมัติ ฿' + amount + '\nสมาชิก: ' + String(input.get('member') || '-').slice(0, 200) + '\nอ้างอิง: ' + data.transRef,
            allowed_mentions: { parse: [] },
          }),
        }).catch(() => {}));
      }
      return reply(result);
    } catch (err) {
      console.log(err.stack || err);
      return fail('ระบบตรวจสลิปขัดข้อง ไม่ต้องโอนซ้ำ กรุณาติดต่อร้าน');
    }
  },
};
