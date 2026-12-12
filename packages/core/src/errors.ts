/** Process exit codes. Documented in docs/reference/exit-codes.md and tested. */
export const ExitCode = {
  OK: 0,
  POLICY_VIOLATION: 1,
  USAGE: 2,
  INCOMPLETE: 3,
  INTERNAL: 4,
} as const;
export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

export type ErrorCode =
  | 'E_USAGE'
  | 'E_CONFIG'
  | 'E_PATH_ESCAPE'
  | 'E_PATH_DENIED'
  | 'E_NOT_FOUND'
  | 'E_INPUT_TOO_LARGE'
  | 'E_PARSE'
  | 'E_SCHEMA'
  | 'E_UNSUPPORTED'
  | 'E_GIT'
  | 'E_GIT_REF'
  | 'E_TIMEOUT'
  | 'E_CANCELLED'
  | 'E_EDITION'
  | 'E_INTERNAL';

const EXIT_BY_CODE: Record<ErrorCode, ExitCode> = {
  E_USAGE: ExitCode.USAGE,
  E_CONFIG: ExitCode.USAGE,
  E_PATH_ESCAPE: ExitCode.USAGE,
  E_PATH_DENIED: ExitCode.USAGE,
  E_NOT_FOUND: ExitCode.USAGE,
  E_INPUT_TOO_LARGE: ExitCode.USAGE,
  E_PARSE: ExitCode.USAGE,
  E_SCHEMA: ExitCode.USAGE,
  E_UNSUPPORTED: ExitCode.USAGE,
  E_GIT_REF: ExitCode.USAGE,
  E_EDITION: ExitCode.USAGE,
  E_GIT: ExitCode.INTERNAL,
  E_TIMEOUT: ExitCode.INTERNAL,
  E_CANCELLED: ExitCode.INTERNAL,
  E_INTERNAL: ExitCode.INTERNAL,
};

export class NgLaunchError extends Error {
  readonly code: ErrorCode;
  readonly hint: string | undefined;
  constructor(code: ErrorCode, message: string, options?: { hint?: string; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NgLaunchError';
    this.code = code;
    this.hint = options?.hint;
  }
  get exitCode(): ExitCode {
    return EXIT_BY_CODE[this.code];
  }
}

export function isNgLaunchError(e: unknown): e is NgLaunchError {
  return e instanceof NgLaunchError;
}

export function toErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
