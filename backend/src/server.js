// Local / traditional Node server. On Vercel, api/index.js exports the
// Express app directly instead.
import app from './app.js';
import { env } from './config/env.js';

app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
