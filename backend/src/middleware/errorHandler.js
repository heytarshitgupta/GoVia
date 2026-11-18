import { ApiError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
}

/* eslint-disable no-unused-vars */
export function errorHandler(error, req, res, _next) {
  const isKnown = error instanceof ApiError;
  const status = isKnown ? error.status : 500;

  if (!isKnown) {
    logger.error('unhandled_error', {
      requestId: req.requestId,
      message: error.message,
      name: error.name,
    });
  }

  const body = {
    success: false,
    error: {
      code: isKnown ? error.code : 'INTERNAL_ERROR',
      message: isKnown ? error.message : 'An unexpected error occurred',
    },
  };

  if (isKnown && error.details) body.error.details = error.details;
  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
    });
  }
  if (error.type === 'entity.parse.failed' || (error instanceof SyntaxError && error.status === 400)) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' },
    });
  }

  return res.status(status).json(body);
}
