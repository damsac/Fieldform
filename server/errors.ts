export type DesignFailureCode =
  | "KEY_MISSING"
  | "CLAUDE_REJECTED"
  | "CLAUDE_RESPONSE_INVALID"
  | "GEOMETRY_BUILD_FAILED"
  | "TIMEOUT";

export class DesignError extends Error {
  readonly code: DesignFailureCode;
  readonly status: number;
  readonly httpStatus?: number;

  constructor(code: DesignFailureCode, message: string, status: number, httpStatus?: number) {
    super(message);
    this.name = "DesignError";
    this.code = code;
    this.status = status;
    this.httpStatus = httpStatus;
  }
}

export function keyMissingError(): DesignError {
  return new DesignError("KEY_MISSING", "Design cannot run because the design service is not configured.", 503);
}

export function claudeRejectedError(httpStatus: number): DesignError {
  return new DesignError(
    "CLAUDE_REJECTED",
    "Claude rejected the design request (HTTP " + httpStatus + ").",
    502,
    httpStatus,
  );
}

export function claudeResponseInvalidError(): DesignError {
  return new DesignError(
    "CLAUDE_RESPONSE_INVALID",
    "Claude's response could not be turned into a design.",
    502,
  );
}

export function geometryBuildFailedError(): DesignError {
  return new DesignError("GEOMETRY_BUILD_FAILED", "The design geometry could not be built.", 500);
}

export function timeoutError(): DesignError {
  return new DesignError("TIMEOUT", "The design request timed out.", 504);
}

export function publicDesignError(error: unknown): { status: number; body: { error: string; code: string; httpStatus?: number } } {
  if (error instanceof DesignError) {
    return {
      status: error.status,
      body: {
        error: error.message,
        code: error.code,
        ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}),
      },
    };
  }
  if (error instanceof Error && (error.name === "AbortError" || /timed out|aborted/i.test(error.message))) {
    const timeout = timeoutError();
    return { status: timeout.status, body: { error: timeout.message, code: timeout.code } };
  }
  const fallback = geometryBuildFailedError();
  return { status: fallback.status, body: { error: fallback.message, code: fallback.code } };
}
