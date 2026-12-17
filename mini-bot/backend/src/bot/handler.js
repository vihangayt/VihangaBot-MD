import { getContentType, normalizeMessageContent, WAMessageStubType } from 'baileys';
import { config } from '../config.js';
import { log } from '../logger.js';
import { pick } from '../utils.js';
import { buildContext, isViewOnce, toNumber } from './context.js';
import { findCommand } from './commands/index.js';
import { getLogo, relayViewOnce } from './media.js';

const IGNORED_TYPES = new Set(['protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage', 'pollUpdateMessage', 'messageContextInfo']);

export async function sendConnectMessage(session, { password }) {
  const s = session.settings;
  const lines = [
    `*⚡ ${config.bot.name} CONNECTED*`,
    '',
    `Your mini bot is now live on this number.`,
    '',
    `╭─「 *Account* 」`,
    `│ 📱 Number: +${session.number}`,
    password ? `│ 🔑 Password: \`${password}\`` : `│ 🔑 Password: unchanged`,
    `│ 🌐 Dashboard: ${config.frontendUrl}/dashboard`,
    `╰──────────`,
    '',
    `╭─「 *Bot* 」`,
    `│ 🔣 Prefix: ${s.prefix || 'none'}`,
    `│ 🛡️ Mode: ${s.mode}`,
    `│ 🖥️ Server: ${config.serverId}`,
    `╰──────────`,
    '',
    password ? '_Keep this password safe. Use it with your number to log in to the dashboard and manage settings._' : '',
    `Type *${s.prefix}menu* to see all commands.`,
    '',
    config.bot.footer,
  ].filter((l) => l !== '');
  await session.send(session.jid, { image: getLogo(), caption: lines.join("\n") });
}

export function attachBot(session, sock) {
  if (sock.__botAttached) return;
  sock.__botAttached = true;
  const typingAt = new Map();

  sock.ev.on('connection.update', ({ connection }) => {
    if (connection !== 'open') return;
    sock.sendPresenceUpdate(session.settings.alwaysOnline ? 'available' : 'unavailable').catch(() => {});
  });

  sock.ev.on('groups.update', (updates) => updates.forEach((u) => u.id && session.groupCache.del(u.id)));
  sock.ev.on('group-participants.update', (u) => session.groupCache.del(u.id));

  sock.ev.on('call', async (calls) => {
    if (!session.settings.antiCall) return;
    for (const c of calls) {
      if (c.status !== 'offer' || c.isGroup) continue;
      try {
        await sock.rejectCall(c.id, c.from);
        if (session.settings.antiCallMessage) await session.send(c.from, { text: session.settings.antiCallMessage });
      } catch (err) {
        log.debug({ err: err.message }, 'anti-call failed');
      }
    }
  });

  sock.ev.on('messages.update', async (updates) => {
    for (const { key, update } of updates) {
      if (update?.messageStubType !== WAMessageStubType.REVOKE || update.message !== null) continue;
      handleRevoke(session, key).catch((err) => log.debug({ err: err.message }, 'anti-delete failed'));
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return;
    for (const msg of messages) {
      try {
        await handleMessage(session, sock, msg, typingAt);
      } catch (err) {
        log.warn({ err: err.message, number: session.number }, 'message handler error');
      }
    }
  });
}

async function handleMessage(session, sock, msg, typingAt) {
  if (!msg?.message || !msg.key?.remoteJid) return;
  const ts = Number(msg.messageTimestamp || 0) * 1000;
  if (ts && Date.now() - ts > 2 * 60_000) return; // skip old/offline backlog
  if (msg.key.id && session.sentIds.get(msg.key.id)) return; // our own bot replies

  const s = session.settings;
  const from = msg.key.remoteJid;
  const content = normalizeMessageContent(msg.message);
  const mtype = content ? getContentType(content) : null;
  if (!mtype || IGNORED_TYPES.has(mtype)) return;

  // ---- Status updates ----
  if (from === 'status@broadcast') {
    if (msg.key.fromMe) return;
    session.msgStore.set(msg.key.id, msg);
    if (s.autoViewStatus || s.autoLikeStatus) await sock.readMessages([msg.key]).catch(() => {});
    if (s.autoLikeStatus) {
      const who = [msg.key.participant, msg.key.participantAlt].filter(Boolean);
      await session
        .send('status@broadcast', { react: { text: pick(s.statusEmojis?.length ? s.statusEmojis : ['💙']), key: msg.key } }, { statusJidList: [...who, session.jid] })
        .catch(() => {});
    }
    return;
  }
  if (from.endsWith('@newsletter') || from.endsWith('@broadcast')) return;

  if (!msg.key.fromMe) session.msgStore.set(msg.key.id, msg);

  const ctx = buildContext(session, sock, msg);

  // ---- Passive features (incoming only) ----
  if (!msg.key.fromMe) {
    if (s.autoRead) sock.readMessages([msg.key]).catch(() => {});
    if (s.presence !== 'off') {
      const last = typingAt.get(from) || 0;
      if (Date.now() - last > 15_000) {
        typingAt.set(from, Date.now());
        sock.sendPresenceUpdate(s.presence === 'recording' ? 'recording' : 'composing', from).catch(() => {});
        setTimeout(() => sock.sendPresenceUpdate('paused', from).catch(() => {}), 4000).unref();
      }
    }
    if (s.antiViewOnce !== 'off' && isViewOnce(msg.message)) {
      relayViewOnce(ctx, msg, s.antiViewOnce === 'chat' ? from : session.jid).catch(() => {});
    }
    if (s.autoReact && !ctx.isCmd) ctx.react(pick(s.reactEmojis?.length ? s.reactEmojis : ['❤️']));
  }

  // ---- Commands ----
  if (!ctx.isCmd || !ctx.command) return;
  const cmd = findCommand(ctx.command);
  if (!cmd) return;

  if (!ctx.isOwner) {
    if (s.mode === 'private') return;
    if (s.mode === 'inbox' && ctx.isGroup) return;
    if (s.mode === 'groups' && !ctx.isGroup) return;
    if (cmd.owner) return ctx.reply('🔒 This command is only for the bot owner.');
  }
  if (cmd.group && !ctx.isGroup) return ctx.reply('👥 This command works only in groups.');

  try {
    await cmd.run(ctx);
  } catch (err) {
    if (!err.userMessage) log.warn({ err: err.message, cmd: cmd.name }, 'command failed');
    await ctx.reply(`❌ ${err.userMessage || 'Something went wrong while running this command.'}`).catch(() => {});
  }
}

async function handleRevoke(session, key) {
  const mode = session.settings.antiDelete;
  if (mode === 'off' || !session.sock) return;
  const original = session.msgStore.get(key.id);
  if (!original || original.key.fromMe) return;
  const chat = original.key.remoteJid;
  const isStatus = chat === 'status@broadcast';
  const isGroup = chat.endsWith('@g.us');
  const senderJid = isGroup || isStatus ? original.key.participantAlt || original.key.participant : original.key.remoteJidAlt || chat;
  const target = mode === 'chat' && !isStatus ? chat : session.jid;

  let where = 'Private chat';
  if (isStatus) where = 'Status';
  else if (isGroup) {
    const meta = session.groupCache.get(chat) || (await session.sock.groupMetadata(chat).catch(() => null));
    where = meta?.subject ? `Group: ${meta.subject}` : 'Group';
  }
  const content = normalizeMessageContent(original.message);
  const header = [
    '*🗑️ ANTI DELETE*',
    `👤 From: @${toNumber(senderJid)}`,
    `💬 Chat: ${where}`,
    `🕒 Time: ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}`,
  ].join('\n');

  await session.send(target, { text: header, mentions: senderJid ? [senderJid] : [] });
  await session.send(target, { forward: original }).catch(async () => {
    const txt = content?.conversation || content?.extendedTextMessage?.text;
    if (txt) await session.send(target, { text: txt });
  });
  session.msgStore.del(key.id);
}
