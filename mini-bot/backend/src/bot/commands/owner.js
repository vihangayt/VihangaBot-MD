import { config } from '../../config.js';
import { updateSettings, validateSettings } from '../../settings.js';
import { manager } from '../../sessions.js';
import { UserError } from './errors.js';

const TOGGLES = {
  autostatus: 'autoViewStatus',
  autolike: 'autoLikeStatus',
  autoread: 'autoRead',
  online: 'alwaysOnline',
  anticall: 'antiCall',
  autoreact: 'autoReact',
};

export default [
  {
    name: 'mode',
    category: 'owner',
    owner: true,
    usage: '<public|private|inbox|groups>',
    desc: 'Who can use the bot',
    async run(ctx) {
      const mode = (ctx.args[0] || '').toLowerCase();
      const { clean } = validateSettings({ mode });
      if (!clean.mode) throw new UserError(`Usage: *${ctx.prefix}mode public|private|inbox|groups*\nCurrent: *${ctx.settings.mode}*`);
      await updateSettings(ctx.session.number, clean);
      await ctx.reply(`🛡️ Mode set to *${mode}*`);
    },
  },
  {
    name: 'setprefix',
    aliases: ['prefix'],
    category: 'owner',
    owner: true,
    usage: '<symbol>',
    desc: 'Change command prefix',
    async run(ctx) {
      const { clean } = validateSettings({ prefix: ctx.args[0] ?? '' });
      if (clean.prefix === undefined || !ctx.args[0]) throw new UserError(`Usage: *${ctx.prefix}setprefix !* (max 3 chars)`);
      await updateSettings(ctx.session.number, clean);
      await ctx.reply(`🔣 Prefix changed to *${clean.prefix}*`);
    },
  },
  {
    name: 'toggle',
    aliases: ['set'],
    category: 'owner',
    owner: true,
    usage: '<feature> <on|off>',
    desc: 'Turn a feature on/off',
    async run(ctx) {
      const key = TOGGLES[(ctx.args[0] || '').toLowerCase()];
      const val = (ctx.args[1] || '').toLowerCase();
      const list = Object.keys(TOGGLES).join(', ');
      if (!key || !['on', 'off'].includes(val)) throw new UserError(`Usage: *${ctx.prefix}toggle <feature> on|off*\nFeatures: ${list}`);
      await updateSettings(ctx.session.number, { [key]: val === 'on' });
      await ctx.reply(`✅ *${ctx.args[0]}* is now *${val}*`);
    },
  },
  {
    name: 'antidelete',
    category: 'owner',
    owner: true,
    usage: '<off|inbox|chat>',
    desc: 'Recover deleted messages',
    async run(ctx) {
      const { clean } = validateSettings({ antiDelete: (ctx.args[0] || '').toLowerCase() });
      if (!clean.antiDelete) throw new UserError(`Usage: *${ctx.prefix}antidelete off|inbox|chat*\nCurrent: *${ctx.settings.antiDelete}*`);
      await updateSettings(ctx.session.number, clean);
      await ctx.reply(`🗑️ Anti delete: *${clean.antiDelete}*`);
    },
  },
  {
    name: 'block',
    category: 'owner',
    owner: true,
    usage: '(reply/@user)',
    desc: 'Block a user',
    async run(ctx) {
      const jid = ctx.mentions[0] || ctx.quoted?.sender || (!ctx.isGroup ? ctx.from : null);
      if (!jid) throw new UserError('Mention or reply to a user.');
      await ctx.sock.updateBlockStatus(jid, 'block');
      await ctx.reply('🚫 Blocked.');
    },
  },
  {
    name: 'unblock',
    category: 'owner',
    owner: true,
    usage: '(reply/@user)',
    desc: 'Unblock a user',
    async run(ctx) {
      const jid = ctx.mentions[0] || ctx.quoted?.sender || (!ctx.isGroup ? ctx.from : null);
      if (!jid) throw new UserError('Mention or reply to a user.');
      await ctx.sock.updateBlockStatus(jid, 'unblock');
      await ctx.reply('✅ Unblocked.');
    },
  },
  {
    name: 'setbio',
    aliases: ['bio'],
    category: 'owner',
    owner: true,
    usage: '<text>',
    desc: 'Update your About',
    async run(ctx) {
      if (!ctx.text) throw new UserError(`Usage: *${ctx.prefix}setbio Hello world*`);
      await ctx.sock.updateProfileStatus(ctx.text.slice(0, 139));
      await ctx.reply('✍️ About updated.');
    },
  },
  {
    name: 'restart',
    category: 'owner',
    owner: true,
    desc: 'Reconnect your bot',
    async run(ctx) {
      await ctx.reply('♻️ Restarting your bot...');
      await manager.restartNumber(ctx.session.number);
    },
  },
  {
    name: 'dashboard',
    aliases: ['web', 'site'],
    category: 'owner',
    owner: true,
    desc: 'Dashboard link',
    async run(ctx) {
      await ctx.reply(`🌐 *Dashboard:* ${config.frontendUrl}/dashboard\nLog in with +${ctx.session.number} and your password.`);
    },
  },
];
