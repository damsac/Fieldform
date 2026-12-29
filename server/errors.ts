export interface DesignTiming {
  claudeMs: number;
  geometryMs: number;
  responseBytes: number;
}

export function emptyTiming(): DesignTiming {
  return { claudeMs: 0, geometryMs: 0, responseBytes: 0 };
}

export type DesignFailureCode =
  | "KEY_MISSING"
  | "CLAUDE_REJECTED"
  | "CLAUDE_RESPONSE_INVALID"
  | "GEOMETRY_BUILD_FAILED"
  | "GEOMETRY_TOO_COMPLEX"
  | "GEOMETRY_TOO_LARGE"
  | "RESPONSE_TOO_LARGE"
  | "TIMEOUT"
  | "FUNCTION_FAILED";

export class DesignError extends Error {
  readonly code: DesignFailureCode;
  readonly status: number;
  readonly httpStatus?: number;
  timing?: DesignTiming;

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

export function claudeRejectedError(httpStatus: number, message?: string): DesignError {
  return new DesignError(
    "CLAUDE_REJECTED",
    message || "Claude rejected the design request (HTTP " + httpStatus + ").",
    502,
    httpStatus,
  );
}

export function claudeResponseInvalidError(message?: string): DesignError {
  return new DesignError(
    "CLAUDE_RESPONSE_INVALID",
    message || "Claude's response could not be turned into a design.",
    502,
  );
}

export function geometryBuildFailedError(): DesignError {
  return new DesignError("GEOMETRY_BUILD_FAILED", "The design geometry could not be built.", 500);
}

export function geometryTooComplexError(parts: number, solids: number): DesignError {
  return new DesignError(
    "GEOMETRY_TOO_COMPLEX",
    "This custom design is too complex to build and return (" +
      parts +
      " parts, " +
      solids +
      " solids). Fieldform did not substitute a preset. Describe a simpler version of the same piece.",
    422,
  );
}

export function geometryTooLargeError(triangles: number, limit: number): DesignError {
  return new DesignError(
    "GEOMETRY_TOO_LARGE",
    "This custom design produced " +
      triangles +
      " triangles, which is over the " +
      limit +
      " triangle limit for one response. Fieldform did not substitute a preset. Describe a simpler version of the same piece.",
    422,
  );
}

export function responseTooLargeError(bytes: number, limit: number): DesignError {
  return new DesignError(
    "RESPONSE_TOO_LARGE",
    "This custom design would be " +
      bytes +
      " bytes, which is over the " +
      limit +
      " byte limit for one response. Fieldform did not substitute a preset. Describe a simpler version of the same piece.",
    422,
  );
}

export const DESIGN_TIMEOUT_MESSAGE =
  "The design took too long. Press Design again, or describe a simpler version of the same piece.";

export function timeoutError(message = DESIGN_TIMEOUT_MESSAGE): DesignError {
  return new DesignError("TIMEOUT", message, 504);
}

export function publicDesignError(
  error: unknown,
  timing?: DesignTiming,
): { status: number; body: { error: string; code: string; httpStatus?: number; timing: DesignTiming } } {
  const used = (error instanceof DesignError && error.timing) || timing || emptyTiming();
  if (error instanceof DesignError) {
    return {
      status: error.status,
      body: {
        error: error.message,
        code: error.code,
        ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}),
        timing: used,
      },
    };
  }
  if (error instanceof Error && (error.name === "AbortError" || /timed out|aborted|ran out of time|took too long/i.test(error.message))) {
    const timeout = timeoutError();
    return { status: timeout.status, body: { error: timeout.message, code: timeout.code, timing: used } };
  }
  const fallback = geometryBuildFailedError();
  return { status: fallback.status, body: { error: fallback.message, code: fallback.code, timing: used } };
}
