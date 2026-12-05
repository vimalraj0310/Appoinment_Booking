import { z } from 'zod';

/**
 * Validates request parts with Zod and stores the parsed values on
 * `req.valid` ({ body, query, params }). Throws ZodError, which the central
 * error handler turns into a 400 response with per-field details.
 */
export const validate =
  ({ body, query, params } = {}) =>
  (req, _res, next) => {
    req.valid = {
      params: params ? params.parse(req.params) : req.params,
      query: query ? query.parse(req.query) : req.query,
      body: body ? body.parse(req.body ?? {}) : req.body,
    };
    next();
  };

export const idParams = z.object({ id: z.string().uuid('Invalid id') });
