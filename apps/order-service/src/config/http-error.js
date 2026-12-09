import { AppError } from '@foodiego/core';

/** Error that the global handler renders as {success:false, code, message}. */
export const httpError = (statusCode, code, message, extra = {}) =>
  Object.assign(new AppError(message, statusCode, code), extra);
