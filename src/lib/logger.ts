export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogContext {
  route?: string;
  status?: number;
  code?: string;
  props?: Record<string, unknown>;
  errorMessage?: string;
}

const FORBIDDEN_LOG_KEYS = [
  'email',
  'password',
  'apikey',
  'api_key',
  'secret',
  'webhooksecret',
  'token',
  'authorization',
  'cookie',
  'rawtext',
  'html',
] as const;

const SAFE_METRIC_KEYS = new Set([
  'totaltokens',
  'prompttokens',
  'outputtokens',
]);

export function sanitizeLogProps(
  props?: Record<string, unknown>,
): Record<string, string | number | boolean> {
  if (!props) {
    return {};
  }

  const sanitized: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(props)) {
    const cleanKey = key.trim().slice(0, 40);
    if (!cleanKey) {
      continue;
    }

    const lower = cleanKey.toLowerCase();
    const isForbidden =
      !SAFE_METRIC_KEYS.has(lower) &&
      FORBIDDEN_LOG_KEYS.some((forbidden) => lower.includes(forbidden));
    if (isForbidden) {
      continue;
    }

    if (typeof value === 'string') {
      sanitized[cleanKey] = value.trim().slice(0, 160);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[cleanKey] = value;
    } else if (typeof value === 'boolean') {
      sanitized[cleanKey] = value;
    }
  }

  return sanitized;
}

export function formatStructuredLog(
  level: LogLevel,
  event: string,
  context: StructuredLogContext = {},
): string {
  const safeProps = sanitizeLogProps(context.props);
  const payload: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    event,
  };

  if (context.route) {
    payload.route = context.route;
  }
  if (typeof context.status === 'number') {
    payload.status = context.status;
  }
  if (context.code) {
    payload.code = context.code;
  }
  if (Object.keys(safeProps).length > 0) {
    payload.props = safeProps;
  }
  if (context.errorMessage) {
    payload.errorMessage = context.errorMessage.trim().slice(0, 300);
  }

  return JSON.stringify(payload);
}

export function logServerEvent(
  level: LogLevel,
  event: string,
  context: StructuredLogContext = {},
): void {
  const line = formatStructuredLog(level, event, context);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}
