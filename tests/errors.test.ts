import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claudeRejectedError,
  claudeResponseInvalidError,
  geometryBuildFailedError,
  keyMissingError,
  publicDesignError,
  timeoutError,
} from "../server/errors";

test("design failures expose a safe specific reason", () => {
  assert.equal(publicDesignError(keyMissingError()).body.code, "KEY_MISSING");
  assert.match(publicDesignError(claudeRejectedError(400)).body.error, /HTTP 400/);
  assert.equal(publicDesignError(claudeResponseInvalidError()).body.code, "CLAUDE_RESPONSE_INVALID");
  assert.equal(publicDesignError(geometryBuildFailedError()).body.code, "GEOMETRY_BUILD_FAILED");
  assert.equal(publicDesignError(timeoutError()).body.code, "TIMEOUT");
  assert.match(publicDesignError(timeoutError()).body.error, /took too long/);
  assert.match(publicDesignError(timeoutError()).body.error, /Press Design again/);
  assert.match(publicDesignError(timeoutError()).body.error, /simplify|simpler/);
  assert.equal(typeof publicDesignError(timeoutError()).body.timing.claudeMs, "number");
  assert.equal(typeof publicDesignError(timeoutError()).body.timing.geometryMs, "number");
  assert.equal(typeof publicDesignError(timeoutError()).body.timing.responseBytes, "number");
  assert.doesNotMatch(JSON.stringify(publicDesignError(claudeRejectedError(401)).body), /sk-|api[_-]?key/i);
});
