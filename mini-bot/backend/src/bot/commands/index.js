import general from './general.js';
import tools from './tools.js';
import group from './group.js';
import owner from './owner.js';

export const commands = [...general, ...tools, ...group, ...owner];
export const CATEGORIES = [
  ['general', '🏠 GENERAL'],
  ['tools', '🧰 TOOLS & MEDIA'],
  ['download', '📥 DOWNLOAD'],
  ['group', '👥 GROUP'],
  ['owner', '👑 OWNER'],
];

const index = new Map();
for (const c of commands) {
  for (const n of [c.name, ...(c.aliases || [])]) index.set(n.toLowerCase(), c);
}

export const findCommand = (name) => index.get(name);
