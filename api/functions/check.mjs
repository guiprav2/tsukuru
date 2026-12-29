import { handle } from '../lib/handlers.mjs';
export default handle('check');
// const, not let, as Netlify reads it from the source without running it
export const config = { path: '/v1/check', rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
