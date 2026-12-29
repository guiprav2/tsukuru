import { handle } from '../lib/handlers.mjs';
export default handle('activate');
// const, not let, as Netlify reads it from the source without running it
export const config = { path: '/v1/activate', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
