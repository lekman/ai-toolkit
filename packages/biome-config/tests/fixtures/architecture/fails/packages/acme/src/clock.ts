export class Clock {
  static stamp(): number {
    return Date.now(); // expect: plugin/logic-takes-now
  }

  static today(): Date {
    return new Date(); // expect: plugin/logic-takes-now
  }

  static elapsed(start: number): number {
    return performance.now() - start; // expect: plugin/logic-takes-now
  }
}
