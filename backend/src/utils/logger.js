import env from '../config/env.js';

const levels = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = levels[env.logLevel] ?? levels.info;

const write = (level, event, fields = {}) => {
  if ((levels[level] ?? levels.info) < threshold) return;
  const record = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields,
  };
  const line = JSON.stringify(record);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

export const logger = {
  debug: (event, fields) => write('debug', event, fields),
  info: (event, fields) => write('info', event, fields),
  warn: (event, fields) => write('warn', event, fields),
  error: (event, fields) => write('error', event, fields),
};
