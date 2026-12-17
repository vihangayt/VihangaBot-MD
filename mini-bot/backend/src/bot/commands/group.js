import { groupRoles } from '../context.js';
import { UserError } from './errors.js';

async function needAdmin(ctx, { bot = true } = {}) {
  const r = await groupRoles(ctx);
  if (!r.senderAdmin && !ctx.isOwner) throw new UserError('Only group admins can use this.');
  if (bot && !r.botAdmin) throw new UserError('Make me an admin first.');
  return r;
}

function targets(ctx) {
  const list = [...ctx.mentions];
  if (ctx.quoted?.sender) list.push(ctx.quoted.sender);
  for (const a of ctx.args) {
    const n = a.replace(/\D/g, '');
    if (n.length >= 8 && n.length <= 15) list.push(`${n}@s.whatsapp.net`);
  }
  return [...new Set(list)];
}

function participantAction(name, action, aliases, desc, done) {
  return {
    name, aliases, category: 'group', group: true, usage: '@user', desc,
    async run(ctx) {
      await needAdmin(ctx);
      const users = targets(ctx);
      if (!users.length) throw new UserError(`Mention or reply to a user: *${ctx.prefix}${name} @user*`);
      const res = await ctx.sock.groupParticipantsUpdate(ctx.from, users, action);
      ctx.session.groupCache.del(ctx.from);
      const ok = res.filter((r) => String(r.status) === '200').length;
      await ctx.reply(ok ? `${done} ${ok} user(s).` : '⚠️ Could not update those users.');
    },
  };
}

export default [
  {
    name: 'tagall',
    aliases: ['everyone'],
    category: 'group',
    group: true,
    usage: '[message]',
    desc: 'Mention every member',
    async run(ctx) {
      const { meta } = await needAdmin(ctx, { bot: false });
      const ids = meta.participants.map((p) => p.id);
      let text = `*📢 ${ctx.text || 'Attention everyone!'}*\n\n`;
      for (const id of ids) text += `◈ @${id.split('@')[0]}\n`;
      await ctx.session.send(ctx.from, { text, mentions: ids });
    },
  },
  {
    name: 'hidetag',
    aliases: ['ht'],
    category: 'group',
    group: true,
    usage: '<message>',
    desc: 'Silent mention all',
    async run(ctx) {
      const { meta } = await needAdmin(ctx, { bot: false });
      await ctx.session.send(ctx.from, { text: ctx.text || '📢', mentions: meta.participants.map((p) => p.id) });
    },
  },
  participantAction('kick', 'remove', ['remove'], 'Remove member', '👋 Removed'),
  participantAction('add', 'add', [], 'Add member by number', '➕ Added'),
  participantAction('promote', 'promote', [], 'Make admin', '⬆️ Promoted'),
  participantAction('demote', 'demote', [], 'Remove admin', '⬇️ Demoted'),
  {
    name: 'mute',
    aliases: ['close'],
    category: 'group',
    group: true,
    desc: 'Only admins can message',
    async run(ctx) {
      await needAdmin(ctx);
      await ctx.sock.groupSettingUpdate(ctx.from, 'announcement');
      await ctx.reply('🔒 Group closed. Only admins can send messages.');
    },
  },
  {
    name: 'unmute',
    aliases: ['open'],
    category: 'group',
    group: true,
    desc: 'Everyone can message',
    async run(ctx) {
      await needAdmin(ctx);
      await ctx.sock.groupSettingUpdate(ctx.from, 'not_announcement');
      await ctx.reply('🔓 Group opened. Everyone can send messages.');
    },
  },
  {
    name: 'link',
    aliases: ['invite'],
    category: 'group',
    group: true,
    desc: 'Group invite link',
    async run(ctx) {
      await needAdmin(ctx);
      const code = await ctx.sock.groupInviteCode(ctx.from);
      await ctx.reply(`🔗 https://chat.whatsapp.com/${code}`);
    },
  },
  {
    name: 'revoke',
    aliases: ['resetlink'],
    category: 'group',
    group: true,
    desc: 'Reset invite link',
    async run(ctx) {
      await needAdmin(ctx);
      const code = await ctx.sock.groupRevokeInvite(ctx.from);
      await ctx.reply(`♻️ New link: https://chat.whatsapp.com/${code}`);
    },
  },
  {
    name: 'ginfo',
    aliases: ['groupinfo'],
    category: 'group',
    group: true,
    desc: 'Group details',
    async run(ctx) {
      const meta = await ctx.groupMeta();
      const admins = meta.participants.filter((p) => p.admin).length;
      await ctx.reply([
        `*👥 ${meta.subject}*`,
        `Members: ${meta.participants.length}`,
        `Admins: ${admins}`,
        `Created: ${meta.creation ? new Date(meta.creation * 1000).toDateString() : '—'}`,
        meta.desc ? `\n${meta.desc}` : '',
      ].filter(Boolean).join('\n'));
    },
  },
  {
    name: 'leave',
    category: 'group',
    group: true,
    owner: true,
    desc: 'Bot leaves the group',
    async run(ctx) {
      await ctx.reply('👋 Bye!');
      await ctx.sock.groupLeave(ctx.from);
    },
  },
];
