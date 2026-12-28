import { FloorCounter } from '../src/stairs/floorCounter';

const START = 1_800_000_000_000;
/** Pressure in hPa at a height in metres, on a day with the given pressure at the ground. */
const pressureAt = (height: number, ground = 1009) => ground * (1 - height / 44_330) ** 5.255;

/** Moves between heights at a speed, reading four times a second with sensor noise. */
class Phone {
  readonly counter = new FloorCounter();
  floors = 0;
  private time = START;
  private height = 0;
  private seed = 1;

  constructor(private readonly noise = 0.03) {}

  go(height: number, metresPerSecond: number) {
    const seconds = Math.abs(height - this.height) / metresPerSecond;
    const from = this.height;
    const steps = Math.max(1, Math.round(seconds * 4));
    for (let i = 1; i <= steps; i++) this.read(from + ((height - from) * i) / steps);
    return this;
  }

  rest(seconds: number, drift = 0) {
    const from = this.height;
    for (let i = 1; i <= seconds * 4; i++) this.read(from + (drift * i) / (seconds * 4));
    return this;
  }

  /** The screen is off: time passes and the phone moves, but nothing is read. */
  unread(height: number, seconds: number) {
    this.height = height;
    this.time += seconds * 1000;
    return this.rest(2);
  }

  private read(height: number) {
    this.height = height;
    this.time += 250;
    // Repeatable noise between -1 and 1.
    this.seed = (this.seed * 48_271) % 2_147_483_647;
    const noise = (this.seed / 2_147_483_647) * 2 - 1;
    this.floors += this.counter.add(pressureAt(height) + noise * this.noise, this.time);
  }
}

test.each([1, 3, 10, 40])('counts %i floors climbed without a break', (floors) => {
  expect(new Phone().rest(5).go(floors * 3, 0.3).rest(5).floors).toBe(floors);
});

test('counts floors climbed with a rest on each landing', () => {
  const phone = new Phone().rest(5);
  for (let floor = 1; floor <= 12; floor++) phone.go(floor * 3, 0.4).rest(20);
  expect(phone.floors).toBe(12);
});

test('going down counts nothing, and going up again counts', () => {
  const phone = new Phone().rest(5);
  for (let lap = 0; lap < 5; lap++) phone.go(12, 0.35).rest(5).go(0, 0.5).rest(5);
  expect(phone.floors).toBe(20);
});

test('sitting still while the weather changes counts nothing', () => {
  expect(new Phone().rest(15 * 60, 1.4).rest(15 * 60, -1.4).floors).toBe(0);
});

test('a lift counts nothing, but the stairs after it do', () => {
  const phone = new Phone().rest(5).go(30, 1.2).rest(5);
  expect(phone.floors).toBeLessThanOrEqual(1);
  const before = phone.floors;
  expect(phone.go(45, 0.3).rest(5).floors - before).toBe(5);
});

test('one wrong reading counts nothing', () => {
  const counter = new FloorCounter();
  const readings = Array.from({ length: 40 }, (_, i) => (i === 20 ? 990 : 1009));
  const floors = readings.map((pressure, i) => counter.add(pressure, START + i * 250));
  expect(floors.every((added) => added === 0)).toBe(true);
});

test('floors climbed with the screen off are counted when it is on again', () => {
  expect(new Phone().rest(5).unread(18, 90).floors).toBe(6);
});
