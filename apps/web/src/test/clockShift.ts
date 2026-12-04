// @ts-nocheck -- plain Date subclass; see apps/api/test/helpers/clockShift.js
// Test-only: move the clock forward by CLOCK_SHIFT_DAYS (e.g. CLOCK_SHIFT_DAYS=60 npx vitest run),
// to prove no test depends on today's real date ("time bombs"). Does nothing when unset.
const days = Number(process.env.CLOCK_SHIFT_DAYS || 0);
if (days) {
  const OFFSET = days * 86400000;
  const RealDate = globalThis.Date;
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + OFFSET);
      else super(...args);
    }
    static now() {
      return RealDate.now() + OFFSET;
    }
    static [Symbol.hasInstance](value) {
      return value instanceof RealDate;
    }
  }
  // Libraries that look a type up by name (mongoose schemas) still see "Date".
  Object.defineProperty(ShiftedDate, "name", { value: "Date" });
  globalThis.Date = ShiftedDate;
}
