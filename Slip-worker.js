const ORIGIN = 'https://zo2mqoe.github.io';

export default {
  async fetch(request, env, ctx) {
    const cors = {
      'Access-Control-Allow-Origin': ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    const reply = (body, status = 200) => Response.json(body, { status, headers: cors });
    const fail = (message, status = 400) => reply({ status: 'error', message }, status);

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST' || request.headers.get('Origin') !== ORIGIN) return fail('ไม่อนุญาต', 403);

    let slip, member;
    try {
      const form = await request.formData();
      slip = form.get('slip');
      member = String(form.get('member') || '-').slice(0, 100);
    } catch {}
    if (!slip || typeof slip === 'string' || !slip.type.startsWith('image/') || slip.size > 5e6)
      return fail('แนบรูปสลิปขนาดไม่เกิน 5MB');

    // log=true: SlipOK เช็กบัญชีผู้รับที่ลงทะเบียนไว้ และกันสลิปซ้ำ
    const body = new FormData();
    body.append('files', slip, 'slip.jpg');
    body.append('log', 'true');

    let res, out;
    try {
      res = await fetch(`https://api.slipok.com/api/line/apikey/${env.SLIPOK_BRANCH}`, {
        method: 'POST',
        headers: { 'x-authorization': env.SLIPOK_KEY },
        body,
      });
      out = await res.json();
    } catch (e) {
      console.log('slipok failed', String(e));
      return fail('ตรวจสลิปไม่ได้ชั่วคราว ลองใหม่อีกครั้ง', 502);
    }

    const d = out?.data;
    if (!res.ok || !out.success || !d?.success || !(Number(d.amount) > 0)) {
      console.log('slipok rejected', out?.code, out?.message);
      const messages = {
        1007: 'รูปนี้ไม่มี QR หรือไม่พบรายการ',
        1008: 'QR นี้ไม่ใช่สลิปโอนเงิน',
        1010: 'ธนาคารยังไม่ส่งข้อมูล รอสักครู่แล้วส่งใหม่',
        1012: 'สลิปนี้ใช้ไปแล้ว',
        1014: 'บัญชีผู้รับไม่ใช่บัญชีของร้าน',
      };
      return fail(messages[out?.code] || 'ตรวจสลิปไม่ผ่าน กรุณาติดต่อร้าน');
    }

    const result = {
      status: 'success',
      amount: Number(d.amount),
      ref: d.transRef,
      senderName: d.sender?.displayName || d.sender?.name || '-',
      senderAccount: d.sender?.account?.value || d.sender?.proxy?.value || '-',
      receiverName: d.receiver?.displayName || d.receiver?.name || '-',
    };

    if (env.WEBHOOK_URL) {
      ctx.waitUntil(fetch(env.WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          allowed_mentions: { parse: [] },
          content: `✅ สลิปผ่าน ${result.amount} บาท\nผู้โอน: ${result.senderName} (${result.senderAccount})\nผู้รับ: ${result.receiverName}\nสมาชิก: ${member}\nอ้างอิง: ${result.ref}`,
        }),
      }).catch(() => {}));
    }
    return reply(result);
  },
};
