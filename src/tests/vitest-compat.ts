// Simple test runner compatible with vitest/jest-style APIs
// These files can be executed with vitest: npx vitest run

function makeAssertions(actual: unknown, inverted: boolean = false) {
  return {
    toBe(expected: unknown) {
      const pass = actual === expected;
      if (inverted ? pass : !pass) {
        throw new Error(
          inverted
            ? `Expected ${JSON.stringify(actual)} not to be ${JSON.stringify(expected)}`
            : `Expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`
        );
      }
    },
    toContain(expected: string) {
      if (typeof actual !== "string") {
        throw new Error(`Expected "${JSON.stringify(actual)}" to be a string`);
      }
      const pass = actual.includes(expected);
      if (inverted ? pass : !pass) {
        throw new Error(
          inverted
            ? `Expected "${actual}" not to contain "${expected}"`
            : `Expected "${actual}" to contain "${expected}"`
        );
      }
    },
    toBeTruthy() {
      const pass = !!actual;
      if (inverted ? pass : !pass) {
        throw new Error(inverted ? `Expected ${JSON.stringify(actual)} to be falsy` : `Expected ${JSON.stringify(actual)} to be truthy`);
      }
    },
    toBeFalsy() {
      const pass = !actual;
      if (inverted ? pass : !pass) {
        throw new Error(inverted ? `Expected ${JSON.stringify(actual)} to be truthy` : `Expected ${JSON.stringify(actual)} to be falsy`);
      }
    },
    toBeNull() {
      const pass = actual === null;
      if (inverted ? pass : !pass) {
        throw new Error(inverted ? `Expected ${JSON.stringify(actual)} not to be null` : `Expected null but got ${JSON.stringify(actual)}`);
      }
    },
    toBeGreaterThanOrEqual(expected: number) {
      if (typeof actual !== "number") {
        throw new Error(`Expected ${JSON.stringify(actual)} to be a number`);
      }
      const pass = actual >= expected;
      if (inverted ? pass : !pass) {
        throw new Error(
          inverted
            ? `Expected ${actual} to be < ${expected}`
            : `Expected ${actual} to be >= ${expected}`
        );
      }
    },
    toBeLessThanOrEqual(expected: number) {
      if (typeof actual !== "number") {
        throw new Error(`Expected ${JSON.stringify(actual)} to be a number`);
      }
      const pass = actual <= expected;
      if (inverted ? pass : !pass) {
        throw new Error(
          inverted
            ? `Expected ${actual} to be > ${expected}`
            : `Expected ${actual} to be <= ${expected}`
        );
      }
    },
  };
}

export function describe(name: string, fn: () => void) {
  fn();
}

export function it(name: string, fn: () => void) {
  fn();
}

export function expect(actual: unknown) {
  return {
    ...makeAssertions(actual, false),
    get not() {
      return makeAssertions(actual, true);
    },
  };
}
