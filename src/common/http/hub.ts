export function hubHttp() {
  const env = process.env.PLUG4MARKET_ENV ?? 'sandbox';
  if (env !== 'sandbox' && env !== 'production') {
    throw new Error('PLUG4MARKET_ENV deve ser sandbox ou production');
  }
  return {
    baseURL: env === 'production'
      ? 'https://api.plug4market.com.br'
      : 'https://api.sandbox.plug4market.com.br',
    timeout: 15000,
    maxRedirects: 0,
  };
}
