import sharp from 'sharp';
import webp from 'node-webpmux';
import { getContentType, normalizeMessageContent } from 'baileys';
import { config } from '../../config.js';
import { relayViewOnce } from '../media.js';
import { UserError } from './errors.js';

export async function toSticker(buf, animated) {
  const img = await sharp(buf, { animated })
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 80, effort: 4 })
    .toBuffer();
  const exif = {
    'sticker-pack-id': `vihanga-md-${Date.now()}`,
    'sticker-pack-name': config.bot.name,
    'sticker-pack-publisher': config.bot.ownerName,
    emojis: ['⚡'],
  };
  const json = Buffer.from(JSON.stringify(exif), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const data = Buffer.concat([head, json]);
  data.writeUIntLE(json.length, 14, 4);
  const w = new webp.Image();
  await w.load(img);
  w.exif = data;
  return w.save(null);
}

/** Media message to work on: the quoted one, or the command message itself. */
function targetMedia(ctx, types) {
  if (ctx.quoted && types.includes(ctx.quoted.type)) return { m: { key: ctx.quoted.key, message: ctx.quoted.message }, type: ctx.quoted.type };
  if (types.includes(ctx.type)) return { m: ctx.msg, type: ctx.type };
  return null;
}

export default [
  {
    name: 'sticker',
    aliases: ['s', 'stiker'],
    category: 'tools',
    usage: '(reply image/gif)',
    desc: 'Image to sticker',
    async run(ctx) {
      const t = targetMedia(ctx, ['imageMessage', 'videoMessage']);
      if (!t) throw new UserError(`Reply to an image with *${ctx.prefix}sticker*`);
      const media = normalizeMessageContent(t.m.message)[t.type];
      const isGif = t.type === 'videoMessage' && media.gifPlayback;
      if (t.type === 'videoMessage' && !isGif) throw new UserError('Only images and GIFs can be turned into stickers.');
      await ctx.react('⏳');
      const buf = await ctx.download(t.m);
      const sticker = await toSticker(buf, isGif);
      await ctx.session.send(ctx.from, { sticker }, { quoted: ctx.msg });
      await ctx.react('✅');
    },
  },
  {
    name: 'toimg',
    aliases: ['toimage'],
    category: 'tools',
    usage: '(reply sticker)',
    desc: 'Sticker to image',
    async run(ctx) {
      const t = targetMedia(ctx, ['stickerMessage']);
      if (!t) throw new UserError(`Reply to a sticker with *${ctx.prefix}toimg*`);
      const buf = await ctx.download(t.m);
      const png = await sharp(buf).png().toBuffer();
      await ctx.session.send(ctx.from, { image: png, caption: config.bot.footer }, { quoted: ctx.msg });
    },
  },
  {
    name: 'vv',
    aliases: ['viewonce', 'rvo'],
    category: 'tools',
    usage: '(reply view once)',
    desc: 'Open a view-once message',
    async run(ctx) {
      if (!ctx.quoted?.viewOnce) throw new UserError(`Reply to a view-once photo/video with *${ctx.prefix}vv*`);
      const ok = await relayViewOnce(ctx, { key: ctx.quoted.key, message: ctx.quoted.message }, ctx.from, `👁️ View once opened\n${config.bot.footer}`);
      if (!ok) throw new UserError('Unsupported view-once type.');
    },
  },
  {
    name: 'vv2',
    category: 'tools',
    owner: true,
    usage: '(reply view once)',
    desc: 'Open view-once privately in your inbox',
    async run(ctx) {
      if (!ctx.quoted?.viewOnce) throw new UserError(`Reply to a view-once photo/video with *${ctx.prefix}vv2*`);
      await relayViewOnce(ctx, { key: ctx.quoted.key, message: ctx.quoted.message }, ctx.ownJid, `👁️ View once from ${ctx.from.endsWith('@g.us') ? 'a group' : 'a chat'}`);
      await ctx.react('✅');
    },
  },
  {
    name: 'save',
    aliases: ['send', 'sv'],
    category: 'tools',
    owner: true,
    usage: '(reply status/media)',
    desc: 'Save a status or media to your inbox',
    async run(ctx) {
      if (!ctx.quoted) throw new UserError(`Reply to a status or media with *${ctx.prefix}save*`);
      const content = normalizeMessageContent(ctx.quoted.message);
      const type = getContentType(content);
      const m = { key: ctx.quoted.key, message: ctx.quoted.message };
      const caption = content[type]?.caption || '';
      let payload;
      if (type === 'imageMessage') payload = { image: await ctx.download(m), caption };
      else if (type === 'videoMessage') payload = { video: await ctx.download(m), caption };
      else if (type === 'audioMessage') payload = { audio: await ctx.download(m), mimetype: content[type].mimetype || 'audio/mp4' };
      else if (type === 'stickerMessage') payload = { sticker: await ctx.download(m) };
      else if (type === 'documentMessage') payload = { document: await ctx.download(m), mimetype: content[type].mimetype, fileName: content[type].fileName || 'file' };
      else payload = { text: content?.conversation || content?.extendedTextMessage?.text || '…' };
      await ctx.session.send(ctx.ownJid, payload);
      await ctx.react('📥');
    },
  },
  {
    name: 'getpp',
    aliases: ['pp', 'dp'],
    category: 'tools',
    usage: '(reply/@user)',
    desc: 'Get a profile picture',
    async run(ctx) {
      const jid = ctx.mentions[0] || ctx.quoted?.sender || (ctx.isGroup ? ctx.senderJid : ctx.from);
      const url = await ctx.sock.profilePictureUrl(jid, 'image').catch(() => null);
      if (!url) throw new UserError('No profile picture found (it may be hidden).');
      await ctx.session.send(ctx.from, { image: { url }, caption: `🖼️ @${jid.split('@')[0]}`, mentions: [jid] }, { quoted: ctx.msg });
    },
  },
  {
    name: 'tiktok',
    aliases: ['tt', 'ttdl'],
    category: 'download',
    usage: '<link>',
    desc: 'Download TikTok video (no watermark)',
    async run(ctx) {
      const url = (ctx.text || ctx.quoted && normalizeMessageContent(ctx.quoted.message)?.extendedTextMessage?.text || '').match(/https?:\/\/\S*tiktok\.com\S*/i)?.[0];
      if (!url) throw new UserError(`Send a TikTok link: *${ctx.prefix}tiktok https://vt.tiktok.com/...*`);
      await ctx.react('⏳');
      const r = await fetch(`https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(25_000) })
        .then((x) => x.json())
        .catch(() => null);
      const d = r?.code === 0 ? r.data : null;
      if (!d) throw new UserError('Could not fetch that TikTok. Check the link and try again.');
      const caption = `*🎵 TIKTOK*\n\n👤 ${d.author?.nickname || ''}\n📝 ${d.title || ''}\n\n${config.bot.footer}`;
      if (Array.isArray(d.images) && d.images.length) {
        for (const img of d.images.slice(0, 10)) await ctx.session.send(ctx.from, { image: { url: img } });
        await ctx.reply(caption);
      } else {
        await ctx.session.send(ctx.from, { video: { url: d.hdplay || d.play }, caption }, { quoted: ctx.msg });
      }
      await ctx.react('✅');
    },
  },
];
