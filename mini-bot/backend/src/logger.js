import pino from 'pino';

export const log = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

// Baileys is very chatty; keep it quiet unless debugging.
export const waLogger = pino({ level: process.env.WA_LOG_LEVEL || 'silent' });
