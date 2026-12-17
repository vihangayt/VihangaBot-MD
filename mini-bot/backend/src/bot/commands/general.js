import os from 'node:os';
import { config } from '../../config.js';
import { formatUptime } from '../../utils.js';
import { getLogo } from '../media.js';
import { manager } from '../../sessions.js';

const on = (v) => (v ? '✅ On' : '❌ Off');

export default [
  {
    name: 'menu',
    aliases: ['help', 'list', 'commands'],
    category: 'general',
    desc: 'Show all commands',
    async run(ctx) {
      const { commands, CATEGORIES } = await import('./index.js');
      const p = ctx.prefix;
      const up = formatUptime(Date.now() - (ctx.session.connectedAt || Date.now()));
      let text = `╭━━━〔 *⚡ ${config.bot.name}* 〕━━━╮\n`;
      text += `┃ 👋 Hi *${ctx.pushName}*\n`;
      text += `┃ 🔣 Prefix: *${p || 'none'}*\n`;
      text += `┃ 🛡️ Mode: *${ctx.settings.mode}*\n`;
      text += `┃ ⏱️ Uptime: *${up}*\n`;
      text += `┃ 📦 Commands: *${commands.length}*\n`;
      text += `╰━━━━━━━━━━━━━━━━━━━━╯\n`;
      for (const [cat, title] of CATEGORIES) {
        const list = commands.filter((c) => c.category === cat);
        if (!list.length) continue;
        text += `\n*${title}*\n`;
        for (const c of list) text += `  ◈ ${p}${c.name}${c.usage ? ` _${c.usage}_` : ''}\n`;
      }
      text += `\n🌐 ${config.frontendUrl}\n${config.bot.footer}`;
      await ctx.session.send(ctx.from, { image: getLogo(), caption: text }, { quoted: ctx.msg });
    },
  },
  {
    name: 'alive',
    category: 'general',
    desc: 'Check if the bot is online',
    async run(ctx) {
      const up = formatUptime(Date.now() - (ctx.session.connectedAt || Date.now()));
      const caption = [
        `*⚡ ${config.bot.name} IS ALIVE*`,
        '',
        `👤 User: ${ctx.pushName}`,
        `⏱️ Uptime: ${up}`,
        `🖥️ Server: ${config.serverId}`,
        `🧩 Version: ${config.bot.version}`,
        '',
        `Type *${ctx.prefix}menu* for commands.`,
        '',
        config.bot.footer,
      ].join('\n');
      await ctx.session.send(ctx.from, { image: getLogo(), caption }, { quoted: ctx.msg });
    },
  },
  {
    name: 'ping',
    aliases: ['speed'],
    category: 'general',
    desc: 'Response speed',
    async run(ctx) {
      const t = Date.now();
      const m = await ctx.reply('⚡ Pinging...');
      const ms = Date.now() - t;
      await ctx.session.send(ctx.from, { text: `🏓 *Pong!* ${ms} ms`, edit: m.key });
    },
  },
  {
    name: 'uptime',
    aliases: ['runtime'],
    category: 'general',
    desc: 'Bot and server uptime',
    async run(ctx) {
      const h = manager.health();
      await ctx.reply([
        '*⏱️ UPTIME*',
        `Bot: ${formatUptime(Date.now() - (ctx.session.connectedAt || Date.now()))}`,
        `Server: ${formatUptime(process.uptime() * 1000)}`,
        `RAM: ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB / ${(os.totalmem() / 1073741824).toFixed(1)} GB`,
        `Bots on server: ${h.connected}/${h.capacity}`,
      ].join('\n'));
    },
  },
  {
    name: 'owner',
    aliases: ['creator', 'dev'],
    category: 'general',
    desc: 'Bot developer contact',
    async run(ctx) {
      const n = config.bot.ownerNumber;
      const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${config.bot.ownerName}\nORG:${config.bot.name};\nTEL;type=CELL;type=VOICE;waid=${n}:+${n}\nEND:VCARD`;
      await ctx.session.send(ctx.from, { contacts: { displayName: config.bot.ownerName, contacts: [{ vcard }] } }, { quoted: ctx.msg });
    },
  },
  {
    name: 'jid',
    category: 'general',
    desc: 'Show chat / user JID',
    async run(ctx) {
      const target = ctx.quoted?.sender || ctx.mentions[0];
      await ctx.reply(`*Chat:* ${ctx.from}${target ? `\n*User:* ${target}` : ''}`);
    },
  },
  {
    name: 'settings',
    aliases: ['config'],
    category: 'general',
    owner: true,
    desc: 'Show your bot settings',
    async run(ctx) {
      const s = ctx.settings;
      await ctx.reply([
        '*⚙️ BOT SETTINGS*',
        `Prefix: ${s.prefix || 'none'}`,
        `Mode: ${s.mode}`,
        `Auto view status: ${on(s.autoViewStatus)}`,
        `Auto like status: ${on(s.autoLikeStatus)}`,
        `Auto read: ${on(s.autoRead)}`,
        `Presence: ${s.presence}`,
        `Always online: ${on(s.alwaysOnline)}`,
        `Anti delete: ${s.antiDelete}`,
        `Anti view once: ${s.antiViewOnce}`,
        `Anti call: ${on(s.antiCall)}`,
        `Auto react: ${on(s.autoReact)}`,
        '',
        `Change them at ${config.frontendUrl}/dashboard`,
      ].join('\n'));
    },
  },
];
