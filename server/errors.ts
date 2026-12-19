export class HttpError extends Error {
  status: number;
  code: string;
  payload?: unknown;

  constructor(status: number, message: string, code = 'error', payload?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} tidak ditemukan`, 'not_found');
export const badRequest = (message: string, payload?: unknown) => new HttpError(400, message, 'bad_request', payload);
export const conflict = (message: string, payload?: unknown) => new HttpError(409, message, 'conflict', payload);
