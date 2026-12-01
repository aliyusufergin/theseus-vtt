// Chat: a message to everyone, or a whisper to one person (the GM sees whispers too).
import type { Ctx } from '../../src/core/table.ts';

export interface Message { from: string; fromId: string; to: string | null; toName: string | null; text: string; at: number }

export default {
  commands: {
    say(ctx: Ctx, a: { text?: string; to?: string; toName?: string }) {
      const text = String(a?.text ?? '').trim().slice(0, 2000);
      if (!text) return { error: 'Boş mesaj' };
      const to = a?.to ? String(a.to) : null;
      if (to !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(to)) return { error: 'Geçersiz alıcı' };
      const m: Message = { from: ctx.user.name, fromId: ctx.user.id, to, toName: to ? String(a.toName ?? '').slice(0, 40) : null, text, at: ctx.now() };
      ctx.put('messages', ctx.newId(), m, { visibleTo: to ? [ctx.user.id, to] : 'all' });
    },
  },
};
