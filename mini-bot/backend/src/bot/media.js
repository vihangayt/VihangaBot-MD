import { readFileSync } from 'node:fs';
import { getContentType, normalizeMessageContent } from 'baileys';
import { config } from '../config.js';

let logo;
export const getLogo = () => (logo ??= readFileSync(config.bot.logoPath));

export async function relayViewOnce(ctx, msg, target, header) {
  const content = normalizeMessageContent(msg.message);
  const t = getContentType(content);
  if (!['imageMessage', 'videoMessage', 'audioMessage'].includes(t)) return false;
  const buf = await ctx.download(msg);
  const caption = header ?? `👁️ *View once* from @${ctx.senderNumber}${content[t].caption ? `\n\n${content[t].caption}` : ''}`;
  const mentions = ctx.senderJid ? [ctx.senderJid] : [];
  if (t === 'imageMessage') await ctx.session.send(target, { image: buf, caption, mentions });
  else if (t === 'videoMessage') await ctx.session.send(target, { video: buf, caption, mentions });
  else await ctx.session.send(target, { audio: buf, mimetype: content[t].mimetype || 'audio/ogg; codecs=opus', ptt: !!content[t].ptt });
  return true;
}
