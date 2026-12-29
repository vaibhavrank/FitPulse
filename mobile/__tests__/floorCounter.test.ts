import { FloorCounter } from '../src/stairs/floorCounter';
import { Phone, START } from '../test-support/phone';

/** A phone together with the floors counted on it. */
class Climber extends Phone {
  floors = 0;
  constructor() {
    const counter = new FloorCounter();
    super((reading) => {
      this.floors += counter.add(reading);
    });
  }
}
const climber = () => new Climber();

test.each([1, 3, 10, 40])('counts %i floors climbed without a break', (floors) => {
  expect(climber().rest(5).climb(floors * 3, 0.3).rest(5).floors).toBe(floors);
});

test('counts floors climbed with a rest on each landing', () => {
  const phone = climber().rest(5);
  for (let floor = 1; floor <= 12; floor++) phone.climb(floor * 3, 0.4).rest(20);
  expect(phone.floors).toBe(12);
});

test('going down counts nothing, and going up again counts', () => {
  const phone = climber().rest(5);
  for (let lap = 0; lap < 5; lap++) phone.climb(12, 0.35).rest(5).climb(0, 0.5).rest(5);
  expect(phone.floors).toBe(20);
});

test('sitting still while the weather changes counts nothing', () => {
  expect(climber().rest(15 * 60, 1.4).rest(15 * 60, -1.4).floors).toBe(0);
});

test('a lift counts nothing, but the stairs after it do', () => {
  const phone = climber().rest(5).ride(30, 1.2).rest(5);
  expect(phone.floors).toBeLessThanOrEqual(1);
  const before = phone.floors;
  expect(phone.climb(45, 0.3).rest(5).floors - before).toBe(5);
});

test('one wrong reading counts nothing', () => {
  const counter = new FloorCounter();
  const readings = Array.from({ length: 40 }, (_, i) => (i === 20 ? 990 : 1009));
  const floors = readings.map((pressure, i) => counter.add({ pressure, motion: null, time: START + i * 250 }));
  expect(floors.every((added) => added === 0)).toBe(true);
});

test('floors climbed with the screen off are counted when it is on again', () => {
  expect(climber().rest(5).unread(18, 90).floors).toBe(6);
});

test('a slow lift counts nothing', () => {
  expect(climber().rest(5).ride(15, 0.5).rest(5).floors).toBeLessThanOrEqual(1);
});

test('short stops on the stairs are not taken for a lift', () => {
  const phone = climber().rest(5);
  for (let step = 1; step <= 10; step++) phone.climb(step * 3, 0.5).rest(5);
  expect(phone.floors).toBe(10);
});
