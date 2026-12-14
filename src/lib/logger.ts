import { pino, type Logger } from 'pino'

export function createLogger(level: string, pretty = false): Logger {
  return pino({
    level,
    // Never log secrets or PII-bearing headers.
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    ...(pretty && { transport: { target: 'pino-pretty', options: { colorize: true } } }),
  })
}
