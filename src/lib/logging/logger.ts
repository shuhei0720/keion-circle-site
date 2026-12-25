// 共通ロガー。1行の JSON で出す。秘密値は記録しない（docs/rules/logging.md）。

type Fields = Record<string, unknown>

const SECRET_KEY = /pass|token|secret|authorization|cookie|session|link|email/i

function sanitize(fields: Fields | undefined): Fields {
  if (!fields) return {}
  const out: Fields = {}
  for (const [key, value] of Object.entries(fields)) {
    if (SECRET_KEY.test(key)) {
      out[key] = '[伏せ字]'
    } else if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      out[key] = value
    } else if (Array.isArray(value)) {
      out[key] = `[${value.length}件]`
    } else if (value !== undefined) {
      out[key] = '[省略]'
    }
  }
  return out
}

function serializeError(err: unknown) {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack }
  return { name: 'UnknownError', message: String(err) }
}

function write(level: 'info' | 'warn' | 'error', name: string, payload: Fields) {
  const line = JSON.stringify({ level, name, time: new Date().toISOString(), ...payload })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export const log = {
  /** 外部 API の成功・1秒を超える処理・重要な出来事だけに使う */
  info(name: string, fields?: Fields) {
    write('info', name, sanitize(fields))
  },
  warn(name: string, fields?: Fields) {
    write('warn', name, sanitize(fields))
  },
  /** エラーを記録する。握りつぶさず、呼び出し側で再スローすること */
  error(name: string, err: unknown, fields?: Fields) {
    write('error', name, { ...sanitize(fields), err: serializeError(err) })
  },
}
