import { afterEach } from "vitest";
import { setImmediate } from "node:timers/promises";

// Many tests play whole games synchronously. Back to back, they can keep the
// worker's event loop busy past vitest's 60-second RPC timeout on slower CI
// machines ("Timeout calling onTaskUpdate"), so let it breathe after each test.
afterEach(() => setImmediate());
