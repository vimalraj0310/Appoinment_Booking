// Vercel serverless entry: every /api/* request is rewritten to this
// function (see vercel.json) and handled by the Express app.
import app from '../backend/src/app.js';

export default app;
