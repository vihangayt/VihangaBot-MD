import { downloadMediaMessage, getContentType, jidNormalizedUser, normalizeMessageContent } from 'baileys';
import { waLogger } from '../logger.js';

const TEXT_TYPES = {
  conversation: (c) => c,
  extendedTextMessage: (c) => c.text,
  imageMessage: (c) => c.caption,
  videoMessage: (c) => c.caption,
  documentMessage: (c) => c.caption,
  buttonsResponseMessage: (c) => c.selectedButtonId,
  listResponseMessage: (c) => c.singleSelectReply?.selectedRowId,
  templateButtonReplyMessage: (c) => c.selectedId,
  interactiveResponseMessage: (c) => {
    try { return JSON.parse(c.nativeFlowResponseMessage?.paramsJson || '{}').id; } catch { return ''; }
  },
};

export const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'];

export function getBody(content) {
  if (!content) return '';
  const type = getContentType(content);
  const fn = TEXT_TYPES[type];
  return (fn ? fn(content[type]) : '') || '';
}

/** True for view-once media, whichever wrapper WhatsApp used. */
export function isViewOnce(message) {
  if (!message) return false;
  if (message.viewOnceMessage || message.viewOnceMessageV2 || message.viewOnceMessageV2Extension) return true;
  const c = normalizeMessageContent(message);
  const t = c && getContentType(c);
  return !!(t && c[t]?.viewOnce);
}

export const toNumber = (jid) => (jid || '').split('@')[0].split(':')[0];

/** Builds the per-message context used by features and commands. */
export function buildContext(session, sock, msg) {
  const content = normalizeMessageContent(msg.message);
  const type = content ? getContentType(content) : null;
  const from = msg.key.remoteJid;
  const isGroup = from.endsWith('@g.us');
  const fromMe = !!msg.key.fromMe;
  // Prefer phone-number JIDs when WhatsApp hands us a LID.
  const senderJid = fromMe
    ? session.jid
    : isGroup
      ? msg.key.participantAlt || msg.key.participant
      : msg.key.remoteJidAlt || from;
  const senderNumber = toNumber(senderJid);
  const settings = session.settings;
  const isOwner = fromMe || senderNumber === session.number || (settings.sudo || []).includes(senderNumber);

  const body = getBody(content).trim();
  const prefix = settings.prefix ?? '.';
  const isCmd = prefix ? body.startsWith(prefix) : body.length > 0;
  const rest = isCmd ? body.slice(prefix.length).trim() : '';
  const [cmdRaw, ...args] = rest.split(/\s+/);
  const command = isCmd ? (cmdRaw || '').toLowerCase() : '';

  const ctxInfo = type ? content[type]?.contextInfo : null;
  let quoted = null;
  if (ctxInfo?.quotedMessage) {
    const qContent = normalizeMessageContent(ctxInfo.quotedMessage);
    quoted = {
      key: { remoteJid: ctxInfo.remoteJid || from, id: ctxInfo.stanzaId, participant: ctxInfo.participant, fromMe: toNumber(ctxInfo.participant) === session.number },
      message: ctxInfo.quotedMessage,
      raw: ctxInfo.quotedMessage,
      type: qContent ? getContentType(qContent) : null,
      sender: ctxInfo.participant,
      viewOnce: isViewOnce(ctxInfo.quotedMessage),
    };
  }

  const ctx = {
    session, sock, msg, content, type, from, isGroup, fromMe, isOwner, senderJid, senderNumber,
    pushName: msg.pushName || senderNumber,
    body, prefix, isCmd, command, args, text: args.join(' '),
    quoted,
    mentions: ctxInfo?.mentionedJid || [],
    settings,
    reply: (text, extra = {}) => session.send(from, { text, ...extra }, { quoted: msg }),
    react: (emoji) => session.send(from, { react: { text: emoji, key: msg.key } }).catch(() => {}),
    download: (m = msg) => downloadMediaMessage(m, 'buffer', {}, { logger: waLogger, reuploadRequest: sock.updateMediaMessage }),
    groupMeta: async () => {
      let meta = session.groupCache.get(from);
      if (!meta) {
        meta = await sock.groupMetadata(from);
        session.groupCache.set(from, meta);
      }
      return meta;
    },
    ownJid: session.jid,
  };
  return ctx;
}

/** Admin flags for sender and bot in a group (handles LID and PN participants). */
export async function groupRoles(ctx) {
  const meta = await ctx.groupMeta();
  const me = ctx.sock.user;
  const myIds = new Set([jidNormalizedUser(me.id), me.lid && jidNormalizedUser(me.lid)].filter(Boolean));
  const senderIds = new Set([ctx.msg.key.participant, ctx.msg.key.participantAlt, ctx.senderJid].filter(Boolean).map(jidNormalizedUser));
  const isAdmin = (p) => p.admin === 'admin' || p.admin === 'superadmin';
  const ids = (p) => [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean).map(jidNormalizedUser);
  const botAdmin = meta.participants.some((p) => isAdmin(p) && ids(p).some((i) => myIds.has(i)));
  const senderAdmin = ctx.fromMe ? botAdmin : meta.participants.some((p) => isAdmin(p) && ids(p).some((i) => senderIds.has(i)));
  return { meta, botAdmin, senderAdmin };
}
