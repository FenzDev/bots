export function getErrorLogDetails(error: unknown) {
  if (!error || typeof error !== 'object') {
    return {
      message: typeof error === 'string' ? error : String(error),
    };
  }

  const data = error as {
    name?: unknown;
    message?: unknown;
    stack?: unknown;
    code?: unknown;
    status?: unknown;
    rawError?: { code?: unknown };
  };
  const message =
    typeof data.message === 'string' ? data.message.slice(0, 1000) : String(error);
  const stack =
    typeof data.stack === 'string' ? data.stack.slice(0, 4000) : undefined;
  const code = data.code ?? data.rawError?.code;

  return {
    name: typeof data.name === 'string' ? data.name : undefined,
    message,
    ...(stack ? { stack } : {}),
    ...(code !== undefined ? { code: String(code) } : {}),
    ...(data.status !== undefined ? { status: String(data.status) } : {}),
  };
}
