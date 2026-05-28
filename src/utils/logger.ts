function timestamp(): string {
  return new Date().toISOString();
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    const extra = meta ? ` ${JSON.stringify(meta)}` : "";
    console.log(`[${timestamp()}] INFO  ${message}${extra}`);
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    const extra = meta ? ` ${JSON.stringify(meta)}` : "";
    console.warn(`[${timestamp()}] WARN  ${message}${extra}`);
  },
  error(message: string, meta?: Record<string, unknown>): void {
    const extra = meta ? ` ${JSON.stringify(meta)}` : "";
    console.error(`[${timestamp()}] ERROR ${message}${extra}`);
  },
};
